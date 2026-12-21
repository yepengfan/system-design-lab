FROM python:3.13-slim AS app
WORKDIR /lab
COPY implementations/grpc/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY implementations/grpc/proto proto
RUN mkdir generated && python -m grpc_tools.protoc -I proto --python_out=generated --grpc_python_out=generated proto/checkout.proto
COPY shared shared
COPY implementations/grpc/src src
ENV PYTHONPATH=/lab:/lab/generated
ENV PYTHONUNBUFFERED=1
CMD ["python", "-m", "src.gateway"]

FROM mcr.microsoft.com/playwright/python:v1.60.0-noble AS verify
WORKDIR /lab
COPY implementations/grpc/requirements.txt implementations/grpc/verification.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r verification.txt playwright==1.60.0
COPY implementations/grpc/proto proto
RUN mkdir generated && python -m grpc_tools.protoc -I proto --python_out=generated --grpc_python_out=generated --mypy_out=generated proto/checkout.proto
COPY shared shared
COPY implementations/grpc/src src
COPY implementations/grpc/tests tests
COPY features features
COPY acceptance acceptance
COPY pyproject.toml .
ENV PYTHONPATH=/lab:/lab/generated
ENV PYTHONUNBUFFERED=1
