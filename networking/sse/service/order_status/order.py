from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True, slots=True)
class OrderEvent:
    id: int
    status: Literal["paid", "shipped", "delivered"]


ORDER_EVENTS = (
    OrderEvent(id=1, status="paid"),
    OrderEvent(id=2, status="shipped"),
    OrderEvent(id=3, status="delivered"),
)
