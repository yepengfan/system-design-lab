import asyncio
import os
import time

import checkout_pb2 as pb
import checkout_pb2_grpc as rpc
import grpc
import pytest


def call_test(experiment):
    async def connect():
        async with grpc.aio.insecure_channel(os.environ["GRPC_TARGET"]) as channel:
            await asyncio.wait_for(channel.channel_ready(), timeout=5)
            await experiment(rpc.CheckoutStub(channel))
    asyncio.run(connect())


def oat_cart():
    return pb.Cart(items=[pb.BasketItem(barcode="1001", quantity=2)])


def test_unary_product_and_unknown_barcode():
    async def check(stub):
        product = await stub.GetProduct(pb.ProductRequest(barcode="1002"), timeout=2)
        assert product == pb.Product(barcode="1002", name="Sourdough", unit_cents=650)
        with pytest.raises(grpc.aio.AioRpcError) as failure:
            await stub.GetProduct(pb.ProductRequest(barcode="9999"), timeout=2)
        assert failure.value.code() == grpc.StatusCode.NOT_FOUND
    call_test(check)


def test_quotes_arrive_increments_before_completion():
    async def check(stub):
        call = stub.GetDeliveryQuotes(oat_cart(), timeout=6)
        started = time.monotonic()
        arrivals = [(quote.carrier, quote.price_cents, time.monotonic() - started)
                    async for quote in call]
        assert [(name, cents) for name, cents, _ in arrivals] == [
            ("Swift", 900), ("Parcel Post", 575), ("Green Route", 700),
        ]
        assert arrivals[1][2] - arrivals[0][2] > 0.5
        assert arrivals[2][2] - arrivals[1][2] > 0.5
        assert await call.code() == grpc.StatusCode.OK
        print(f"Native quote arrivals (carrier, cents, seconds): {arrivals}")
    call_test(check)


def test_quote_cancel_and_deadline():
    async def check(stub):
        cancelled = stub.GetDeliveryQuotes(oat_cart(), timeout=5)
        assert (await cancelled.read()).carrier == "Swift"
        assert cancelled.cancel()
        with pytest.raises(asyncio.CancelledError):
            await cancelled.read()
        assert await cancelled.code() == grpc.StatusCode.CANCELLED

        expired = stub.GetDeliveryQuotes(oat_cart(), timeout=1)
        assert (await expired.read()).carrier == "Swift"
        with pytest.raises(grpc.aio.AioRpcError) as failure:
            await expired.read()
        assert failure.value.code() == grpc.StatusCode.DEADLINE_EXCEEDED
    call_test(check)


def test_basket_response_requires_request_half_close():
    async def check(stub):
        call = stub.CalculateBasket(timeout=5)
        result = asyncio.ensure_future(call)
        await call.write(pb.BasketItem(barcode="1001", quantity=1))
        await call.write(pb.BasketItem(barcode="1002", quantity=2))
        done, _ = await asyncio.wait([result], timeout=0.35)
        assert not done and not call.done(), "Summary arrived before half-close"
        await call.done_writing()
        assert await result == pb.BasketSummary(items=3, subtotal_cents=1780, total_cents=1780)
        assert await call.code() == grpc.StatusCode.OK
    call_test(check)


def test_live_cart_reads_and_writes_independently_with_multiple_updates():
    async def check(stub):
        call = stub.LiveCheckout(timeout=6)
        updates: asyncio.Queue[pb.CartUpdate] = asyncio.Queue()

        async def read():
            async for update in call:
                await updates.put(update)

        reader = asyncio.create_task(read())
        await call.write(pb.CartAction(action_id=1, barcode="1001", operation=pb.CartAction.SCAN))
        first = await asyncio.wait_for(updates.get(), timeout=2)
        assert (first.action_id, first.revision, first.basket.total_cents) == (1, 1, 480)
        await call.write(pb.CartAction(action_id=2, barcode="1002", operation=pb.CartAction.SCAN))
        second = await asyncio.wait_for(updates.get(), timeout=2)
        assert (second.action_id, second.revision, second.basket.total_cents) == (2, 2, 1130)
        promotion = await asyncio.wait_for(updates.get(), timeout=2)
        assert (promotion.action_id, promotion.revision) == (1, 3)
        assert promotion.basket.total_cents == 1030
        assert promotion.basket.discount_cents == 100
        assert not reader.done()
        await call.write(pb.CartAction(action_id=3, barcode="1002", operation=pb.CartAction.REMOVE))
        removed = await asyncio.wait_for(updates.get(), timeout=2)
        assert (removed.action_id, removed.revision, removed.basket.total_cents) == (3, 4, 380)
        await call.done_writing()
        await asyncio.wait_for(reader, timeout=2)
        assert updates.empty()
        assert await call.code() == grpc.StatusCode.OK
    call_test(check)
