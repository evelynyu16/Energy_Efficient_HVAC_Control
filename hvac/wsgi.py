"""WSGI entry point for hosts that only run WSGI apps, such as PythonAnywhere.

FastAPI is an ASGI app. PythonAnywhere web apps cannot run background threads,
so this adapter handles each request on the calling thread: it runs the ASGI
app to completion with asyncio.run, and makes anyio's "run in a worker thread"
call (used by FastAPI for plain `def` endpoints and by StaticFiles) run inline.
"""
import asyncio
import sys

import anyio.to_thread


async def _run_inline(func, *args, abandon_on_cancel=False, cancellable=None, limiter=None):
    return func(*args)


anyio.to_thread.run_sync = _run_inline

from server import app as asgi_app  # noqa: E402

_STATUS = {200: "OK", 201: "Created", 204: "No Content", 304: "Not Modified",
           400: "Bad Request", 404: "Not Found", 405: "Method Not Allowed",
           422: "Unprocessable Entity", 500: "Internal Server Error"}


def _scope(environ):
    headers = []
    for key, value in environ.items():
        if key.startswith("HTTP_"):
            headers.append((key[5:].replace("_", "-").lower().encode("latin-1"), value.encode("latin-1")))
        elif key in ("CONTENT_TYPE", "CONTENT_LENGTH") and value:
            headers.append((key.replace("_", "-").lower().encode("latin-1"), value.encode("latin-1")))
    path = environ.get("PATH_INFO", "/").encode("latin-1").decode("utf-8", "replace")
    port = int(environ.get("SERVER_PORT") or 80)
    return {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": environ.get("SERVER_PROTOCOL", "HTTP/1.1").split("/")[-1],
        "method": environ["REQUEST_METHOD"].upper(),
        "scheme": environ.get("wsgi.url_scheme", "http"),
        "path": path,
        "raw_path": environ.get("PATH_INFO", "/").encode("latin-1"),
        "root_path": environ.get("SCRIPT_NAME", ""),
        "query_string": environ.get("QUERY_STRING", "").encode("latin-1"),
        "headers": headers,
        "client": (environ.get("REMOTE_ADDR", ""), 0),
        "server": (environ.get("SERVER_NAME", "localhost"), port),
    }


def application(environ, start_response):
    length = int(environ.get("CONTENT_LENGTH") or 0)
    body = environ["wsgi.input"].read(length) if length else b""
    sent = {"body": False}
    status, headers, chunks = [500], [], []

    async def receive():
        if not sent["body"]:
            sent["body"] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        if message["type"] == "http.response.start":
            status[0] = message["status"]
            headers.extend((k.decode("latin-1"), v.decode("latin-1")) for k, v in message.get("headers", []))
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    try:
        asyncio.run(asgi_app(_scope(environ), receive, send))
    except Exception:
        start_response("500 Internal Server Error", [("Content-Type", "text/plain")], sys.exc_info())
        return [b"Internal Server Error"]
    code = status[0]
    start_response(f"{code} {_STATUS.get(code, 'Status')}", headers)
    return [b"".join(chunks)]
