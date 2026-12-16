import os
import re
import secrets
import time

from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit, join_room, leave_room

app = Flask(
    __name__,
    template_folder="public",
    static_folder="public",
    static_url_path="/static",
)
# 仅用于为 Flask 会话签名；未配置时会生成进程级随机值。
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY") or secrets.token_hex(32)

_allowed_origins = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
socketio = SocketIO(app, cors_allowed_origins=_allowed_origins or None)

AVATAR_COLORS = frozenset(
    {"#FF6B6B", "#4ECDC4", "#45B7D1", "#96CEB4", "#FFEAA7", "#DDA0DD"}
)
ROOM_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
MAX_NAME_LENGTH = 24
MAX_MESSAGE_LENGTH = 500

# sid -> {"name": str, "avatar": str, "room_id": str}
users = {}


def _normalize_room_id(room_id):
    if not isinstance(room_id, str):
        return None
    room_id = room_id.strip()
    return room_id if ROOM_ID_PATTERN.fullmatch(room_id) else None


def _normalize_user_info(user_info):
    if not isinstance(user_info, dict):
        return None
    name = user_info.get("name")
    avatar = user_info.get("avatar")
    if not isinstance(name, str) or not isinstance(avatar, str):
        return None
    name = name.strip()
    if not name or len(name) > MAX_NAME_LENGTH:
        return None
    if any(ord(char) < 32 or ord(char) == 127 for char in name):
        return None
    if avatar not in AVATAR_COLORS:
        return None
    return {"name": name, "avatar": avatar}


def _room_members(room_id, exclude_sid=None):
    return [
        {"id": sid, "name": user["name"], "avatar": user["avatar"]}
        for sid, user in users.items()
        if user["room_id"] == room_id and sid != exclude_sid
    ]


def _leave_current_room(sid):
    user = users.pop(sid, None)
    if user is None:
        return
    leave_room(user["room_id"])
    emit("user-left", sid, room=user["room_id"], skip_sid=sid)


def _same_room_peer(to_id):
    sender = users.get(request.sid)
    target = users.get(to_id) if isinstance(to_id, str) else None
    if sender is None or target is None or target["room_id"] != sender["room_id"]:
        return None
    return target


def _relay_signaling(event, to_id, payload):
    if not isinstance(payload, dict) or _same_room_peer(to_id) is None:
        return
    # python-socketio 用 tuple 表示一个事件的多个参数。
    emit(event, (request.sid, payload), to=to_id)


@app.route("/")
def index():
    return render_template("index.html")


@socketio.on("join-room")
def handle_join_room(payload):
    room_id = _normalize_room_id(payload.get("roomId")) if isinstance(payload, dict) else None
    user_info = _normalize_user_info(payload.get("userInfo")) if isinstance(payload, dict) else None
    if room_id is None or user_info is None:
        emit("join-error", "昵称、头像或房间号不合法")
        return

    # 同一连接重复加入时先退出旧房间，避免旧房间留下幽灵成员。
    _leave_current_room(request.sid)

    join_room(room_id)
    users[request.sid] = {**user_info, "room_id": room_id}
    emit("room-users", _room_members(room_id, exclude_sid=request.sid))
    emit(
        "user-joined",
        {"id": request.sid, **user_info},
        room=room_id,
        skip_sid=request.sid,
    )
    app.logger.info("%s joined room %s", user_info["name"], room_id)


@socketio.on("offer")
def handle_offer(to_id, offer):
    _relay_signaling("offer", to_id, offer)


@socketio.on("answer")
def handle_answer(to_id, answer):
    _relay_signaling("answer", to_id, answer)


@socketio.on("candidate")
def handle_candidate(to_id, candidate):
    _relay_signaling("candidate", to_id, candidate)


@socketio.on("chat-message")
def handle_chat_message(message):
    user = users.get(request.sid)
    if user is None or not isinstance(message, str):
        return
    message = message.strip()
    if not message or len(message) > MAX_MESSAGE_LENGTH:
        return
    emit(
        "chat-message",
        {
            "id": request.sid,
            "name": user["name"],
            "avatar": user["avatar"],
            "message": message,
            "timestamp": int(time.time() * 1000),
        },
        room=user["room_id"],
    )


@socketio.on("disconnect")
def handle_disconnect():
    user = users.get(request.sid)
    if user is not None:
        _leave_current_room(request.sid)
        app.logger.info("%s left room %s", user["name"], user["room_id"])


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "3000"))
    debug = os.environ.get("FLASK_DEBUG", "0").strip().lower() in {"1", "true", "yes", "on"}
    # 内置 Werkzeug 服务器仅用于本地演示；公网部署请使用反向代理 + HTTPS。
    socketio.run(app, host=host, port=port, debug=debug, allow_unsafe_werkzeug=True)
