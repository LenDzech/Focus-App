import socket

def connect(host, port):
    """Open a TCP connection and return the socket."""
    s = socket.socket()
    s.connect((host, port))
    return s


def send_all(s, data):
    s.sendall(data)
