from starlette.applications import Starlette

from order_status.routes import routes

app = Starlette(routes=routes)
