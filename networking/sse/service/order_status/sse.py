import json

from order_status.order import OrderEvent

KEEPALIVE = ": keepalive\n\n"


def encode_event(event: OrderEvent) -> str:
    data = json.dumps({"status": event.status})
    return f"id: {event.id}\nevent: order-status\ndata: {data}\n\n"
