from collections import Counter
from dataclasses import dataclass


@dataclass(frozen=True)
class Product:
    barcode: str
    name: str
    unit_cents: int


PRODUCTS = {
    product.barcode: product
    for product in (
        Product("1001", "Oat milk", 480),
        Product("1002", "Sourdough", 650),
        Product("1003", "Apples", 320),
    )
}


@dataclass(frozen=True)
class Totals:
    items: int
    subtotal_cents: int
    discount_cents: int
    total_cents: int


class Basket:
    def __init__(self) -> None:
        self.items: Counter[str] = Counter()
        self.promotion = False

    def change(self, barcode: str, quantity: int) -> None:
        if barcode not in PRODUCTS:
            raise KeyError(barcode)
        balance = self.items[barcode] + quantity
        if quantity == 0 or balance < 0 or self.items.total() + quantity > 100:
            raise ValueError("Basket changes must leave 0 to 100 items and no negative quantities")
        self.items[barcode] = balance

    def totals(self) -> Totals:
        subtotal = sum(PRODUCTS[barcode].unit_cents * count
                       for barcode, count in self.items.items())
        discount = 100 * self.items["1001"] if self.promotion else 0
        return Totals(self.items.total(), subtotal, discount, subtotal - discount)
