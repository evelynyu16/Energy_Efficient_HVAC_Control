"""WSGI entry point for hosts that only run WSGI apps, such as PythonAnywhere.

FastAPI is an ASGI app, so a2wsgi wraps it for a WSGI server.
"""
from a2wsgi import ASGIMiddleware
from server import app as asgi_app

application = ASGIMiddleware(asgi_app)
