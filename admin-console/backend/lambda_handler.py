"""AWS Lambda entrypoint for the isolated NockBill Platform Owner Control Plane."""
from mangum import Mangum
from admin_main import app

handler = Mangum(app, lifespan="off")
