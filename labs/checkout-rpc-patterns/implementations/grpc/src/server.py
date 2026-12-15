import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import asdict

import checkout_pb2 as pb
import checkout_pb2_grpc as rpc
import grpc

from shared.basket import PRODUCTS, Basket


def summary(basket: Basket) -> pb.BasketSummary:
    return pb.BasketSummary(**asdict(basket.totals()))


async def change(basket: Basket, barcode: str, quantity: int,
                 context: grpc.aio.ServicerContext) -> None:
    try:
        basket.change(barcode, quantity)
    except KeyError:
        await context.abort(grpc.StatusCode.NOT_FOUND, f"Unknown barcode {barcode}")
    except ValueError as error:
        await context.abort(grpc.StatusCode.INVALID_ARGUMENT, str(error))


class Checkout(rpc.CheckoutServicer):
    async def GetProduct(self, request: pb.ProductRequest,
                         context: grpc.aio.ServicerContext) -> pb.Product:
        product = PRODUCTS.get(request.barcode)
        if product is None:
            await context.abort(grpc.StatusCode.NOT_FOUND, f"Unknown barcode {request.barcode}")
            raise AssertionError("abort must terminate the RPC")
        return pb.Product(**asdict(product))

    async def GetDeliveryQuotes(self, request: pb.Cart, context: grpc.aio.ServicerContext
                                ) -> AsyncIterator[pb.DeliveryQuote]:
        basket = Basket()
        for item in request.items:
            if item.quantity <= 0:
                await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Send a positive quantity")
            await change(basket, item.barcode, item.quantity, context)
        if not basket.items.total():
            await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Send at least one item")

        async def quote(delay: float, carrier: str, base: int, days: int) -> pb.DeliveryQuote:
            await asyncio.sleep(delay)
            return pb.DeliveryQuote(carrier=carrier, price_cents=base + 25 * basket.items.total(),
                                    delivery_days=days)

        tasks = [
            asyncio.create_task(quote(0.35, "Swift", 850, 1)),
            asyncio.create_task(quote(1.35, "Parcel Post", 525, 3)),
            asyncio.create_task(quote(2.45, "Green Route", 650, 2)),
        ]
        try:
            for completed in asyncio.as_completed(tasks):
                yield await completed
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    async def CalculateBasket(self, requests: AsyncIterator[pb.BasketItem],
                              context: grpc.aio.ServicerContext) -> pb.BasketSummary:
        basket = Basket()
        async for item in requests:
            if item.quantity <= 0:
                await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Send a positive quantity")
            await change(basket, item.barcode, item.quantity, context)
        return summary(basket)

    async def LiveCheckout(self, requests: AsyncIterator[pb.CartAction],
                           context: grpc.aio.ServicerContext) -> None:
        basket = Basket()
        revision = 0
        promotion: asyncio.Task[None] | None = None
        write: Callable[[pb.CartUpdate], Awaitable[None]] = context.write
        lock = asyncio.Lock()

        async def update(action_id: int, reason: str) -> None:
            nonlocal revision
            revision += 1
            await write(pb.CartUpdate(action_id=action_id, revision=revision,
                                      reason=reason, basket=summary(basket)))

        async def apply_promotion(action_id: int) -> None:
            await asyncio.sleep(0.9)
            async with lock:
                basket.promotion = True
                await update(action_id, "Oat milk promotion applied")

        try:
            async for action in requests:
                if action.operation not in (pb.CartAction.SCAN, pb.CartAction.REMOVE):
                    await context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Send SCAN or REMOVE")
                async with lock:
                    scan = action.operation == pb.CartAction.SCAN
                    await change(basket, action.barcode, 1 if scan else -1, context)
                    await update(action.action_id, "Item scanned" if scan else "Item removed")
                    if scan and action.barcode == "1001" and promotion is None:
                        promotion = asyncio.create_task(apply_promotion(action.action_id))
            if promotion is not None:
                await promotion
        finally:
            if promotion is not None:
                promotion.cancel()
                await asyncio.gather(promotion, return_exceptions=True)


async def main() -> None:
    server = grpc.aio.server()
    rpc.add_CheckoutServicer_to_server(Checkout(), server)
    server.add_insecure_port("[::]:50051")
    await server.start()
    try:
        await server.wait_for_termination()
    finally:
        await server.stop(grace=0)


if __name__ == "__main__":
    asyncio.run(main())
