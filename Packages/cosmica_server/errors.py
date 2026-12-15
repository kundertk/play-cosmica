"""One error type for the API. The handlers in app.py turn it into {"error": {"code", "message"}}."""


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def bad_request(code, message):
    return ApiError(400, code, message)


def forbidden(code='forbidden', message='You may not do that.'):
    return ApiError(403, code, message)


def not_found(message='Not found.'):
    return ApiError(404, 'not_found', message)


def conflict(code, message):
    return ApiError(409, code, message)
