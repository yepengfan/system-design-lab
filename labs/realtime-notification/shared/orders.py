from enum import StrEnum


class Status(StrEnum):
    RECEIVED = "Received"
    PREPARING = "Preparing"
    READY = "Ready"

    def advance(self) -> "Status":
        match self:
            case Status.RECEIVED:
                return Status.PREPARING
            case Status.PREPARING:
                return Status.READY
            case Status.READY:
                raise ValueError("This order is already ready.")


def order_label(value: object, field: str) -> str:
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 60:
        raise ValueError(f"{field} must have 1 to 60 characters.")
    return value.strip()
