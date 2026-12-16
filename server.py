from flask import Flask, render_template
from flask_socketio import SocketIO, emit, join_room, leave_room, request
import os
import shutil

app = Flask(__name__)
app.config['SECRET_KEY'] = 'secret!'
socketio = SocketIO(app, cors_allowed_origins="*")

users = {}

@app.route('/')
def index():
    return render_template('index.html')

@socketio.on('join-room')
def handle_join_room(room_id, user_info):
    join_room(room_id)
    users[request.sid] = {**user_info, 'room_id': room_id}
    
    room_users = []
    for sid, user in users.items():
        if user['room_id'] == room_id and sid != request.sid:
            room_users.append({'id': sid, **user})
    
    emit('room-users', room_users)
    emit('user-joined', {'id': request.sid, **user_info}, room=room_id, skip_sid=request.sid)
    
    print(f"{user_info['name']} 加入房间 {room_id}")

@socketio.on('offer')
def handle_offer(to_id, offer):
    emit('offer', request.sid, offer, room=to_id)

@socketio.on('answer')
def handle_answer(to_id, answer):
    emit('answer', request.sid, answer, room=to_id)

@socketio.on('candidate')
def handle_candidate(to_id, candidate):
    emit('candidate', request.sid, candidate, room=to_id)

@socketio.on('chat-message')
def handle_chat_message(room_id, message):
    user = users.get(request.sid)
    if user:
        emit('chat-message', {
            'id': request.sid,
            'name': user['name'],
            'avatar': user['avatar'],
            'message': message,
            'timestamp': __import__('time').time() * 1000
        }, room=room_id)

@socketio.on('disconnect')
def handle_disconnect():
    user = users.get(request.sid)
    if user:
        leave_room(user['room_id'])
        emit('user-left', request.sid, room=user['room_id'])
        print(f"{user['name']} 离开房间")
        del users[request.sid]

def setup_files():
    """自动设置正确的文件结构"""
    if not os.path.exists('templates'):
        os.makedirs('templates')
        if os.path.exists('public/index.html'):
            shutil.copy('public/index.html', 'templates/index.html')
    
    if not os.path.exists('static'):
        os.makedirs('static')
        if os.path.exists('public/style.css'):
            shutil.copy('public/style.css', 'static/style.css')
        if os.path.exists('public/app.js'):
            shutil.copy('public/app.js', 'static/app.js')

if __name__ == '__main__':
    setup_files()
    socketio.run(app, host='0.0.0.0', port=3000, debug=True)
