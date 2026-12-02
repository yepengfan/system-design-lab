FROM ghcr.io/astral-sh/uv:0.13.9 AS uv
FROM python:3.13-slim-bookworm AS python

FROM python AS dependencies
WORKDIR /app
COPY --from=uv /uv /bin/uv
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-cache

FROM python
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

RUN groupadd --system app && useradd --system --gid app app
COPY --from=dependencies /app/.venv ./.venv
COPY order_status ./order_status

USER app
EXPOSE 8000
# An empty host lets Uvicorn listen on all interfaces inside the container.
CMD ["/app/.venv/bin/uvicorn", "order_status.app:app", "--host", "", "--port", "8000"]
