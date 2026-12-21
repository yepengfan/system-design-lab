FROM python:3.13-slim AS app
WORKDIR /lab
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN pip install --no-cache-dir aiohttp==3.13.3 \
    && mkdir /data && chown 10001:10001 /data
COPY shared shared
COPY implementations/polling/src src
USER 10001:10001
EXPOSE 8080
CMD ["python", "-m", "src.server"]

FROM mcr.microsoft.com/playwright/python:v1.60.0-noble AS acceptance
WORKDIR /lab
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/lab:/lab/implementations/polling
RUN pip install --no-cache-dir aiohttp==3.13.3 behave==1.3.3 playwright==1.60.0 \
    mypy==1.19.1 ruff==0.14.14
COPY shared shared
COPY features features
COPY acceptance acceptance
COPY implementations/polling/src implementations/polling/src
COPY implementations/polling/tests implementations/polling/tests
