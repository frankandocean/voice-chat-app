const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(express.static(path.join(__dirname, 'public')));

const users = new Map();

io.on('connection', (socket) => {
  console.log('用户连接:', socket.id);

  socket.on('join-room', (roomId, userInfo) => {
    socket.join(roomId);
    users.set(socket.id, { ...userInfo, roomId });
    
    const roomUsers = [];
    for (const [id, user] of users.entries()) {
      if (user.roomId === roomId && id !== socket.id) {
        roomUsers.push({ id, ...user });
      }
    }
    
    socket.emit('room-users', roomUsers);
    socket.to(roomId).emit('user-joined', { id: socket.id, ...userInfo });
    
    console.log(`${userInfo.name} 加入房间 ${roomId}`);
  });

  socket.on('offer', (toId, offer) => {
    socket.to(toId).emit('offer', socket.id, offer);
  });

  socket.on('answer', (toId, answer) => {
    socket.to(toId).emit('answer', socket.id, answer);
  });

  socket.on('candidate', (toId, candidate) => {
    socket.to(toId).emit('candidate', socket.id, candidate);
  });

  socket.on('chat-message', (roomId, message) => {
    const user = users.get(socket.id);
    if (user) {
      io.to(roomId).emit('chat-message', {
        id: socket.id,
        name: user.name,
        avatar: user.avatar,
        message: message,
        timestamp: Date.now()
      });
    }
  });

  socket.on('disconnect', () => {
    const user = users.get(socket.id);
    if (user) {
      socket.to(user.roomId).emit('user-left', socket.id);
      console.log(`${user.name} 离开房间`);
    }
    users.delete(socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
