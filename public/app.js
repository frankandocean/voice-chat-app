let socket;
let localStream;
const peerConnections = new Map();
const participants = new Map();
let currentRoomId;
let currentUserInfo;

const usernameInput = document.getElementById('username');
const roomIdInput = document.getElementById('room-id');
const joinBtn = document.getElementById('join-btn');
const leaveBtn = document.getElementById('leave-btn');
const lobby = document.getElementById('lobby');
const room = document.getElementById('room');
const displayRoomId = document.getElementById('display-room-id');
const participantsDiv = document.getElementById('participants');
const chatMessagesDiv = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');

const colorBtns = document.querySelectorAll('.color-btn');
let selectedColor = '#667eea';

colorBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    colorBtns.forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedColor = btn.dataset.color;
  });
});

colorBtns[0].classList.add('selected');

function generateRoomId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

joinBtn.addEventListener('click', async () => {
  const name = usernameInput.value.trim();
  if (!name) {
    alert('请输入昵称');
    return;
  }

  currentRoomId = roomIdInput.value.trim() || generateRoomId();
  currentUserInfo = {
    name: name,
    avatar: selectedColor
  };

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    
    socket = io();
    
    socket.emit('join-room', currentRoomId, currentUserInfo);
    
    socket.on('room-users', (users) => {
      users.forEach(user => {
        participants.set(user.id, user);
        createPeerConnection(user.id, true);
      });
      renderParticipants();
    });
    
    socket.on('user-joined', (user) => {
      participants.set(user.id, user);
      createPeerConnection(user.id, false);
      renderParticipants();
      addSystemMessage(`${user.name} 加入了房间`);
    });
    
    socket.on('user-left', (userId) => {
      const user = participants.get(userId);
      if (user) {
        addSystemMessage(`${user.name} 离开了房间`);
      }
      participants.delete(userId);
      if (peerConnections.has(userId)) {
        peerConnections.get(userId).close();
        peerConnections.delete(userId);
      }
      renderParticipants();
    });
    
    socket.on('offer', (fromId, offer) => {
      const pc = peerConnections.get(fromId);
      if (pc) {
        pc.setRemoteDescription(new RTCSessionDescription(offer));
        pc.createAnswer().then(answer => {
          pc.setLocalDescription(answer);
          socket.emit('answer', fromId, answer);
        });
      }
    });
    
    socket.on('answer', (fromId, answer) => {
      const pc = peerConnections.get(fromId);
      if (pc) {
        pc.setRemoteDescription(new RTCSessionDescription(answer));
      }
    });
    
    socket.on('candidate', (fromId, candidate) => {
      const pc = peerConnections.get(fromId);
      if (pc) {
        pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
    });
    
    socket.on('chat-message', (msg) => {
      addChatMessage(msg);
    });
    
    lobby.classList.add('hidden');
    room.classList.remove('hidden');
    displayRoomId.textContent = currentRoomId;
    
  } catch (err) {
    console.error('Error:', err);
    alert('无法访问麦克风，请检查权限设置');
  }
});

function createPeerConnection(userId, isOffer) {
  const pc = new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' }
    ]
  });
  
  peerConnections.set(userId, pc);
  
  localStream.getTracks().forEach(track => {
    pc.addTrack(track, localStream);
  });
  
  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('candidate', userId, event.candidate);
    }
  };
  
  pc.ontrack = (event) => {
    const audio = document.createElement('audio');
    audio.srcObject = event.streams[0];
    audio.autoplay = true;
    audio.id = `audio-${userId}`;
    document.body.appendChild(audio);
  };
  
  if (isOffer) {
    pc.createOffer().then(offer => {
      pc.setLocalDescription(offer);
      socket.emit('offer', userId, offer);
    });
  }
}

function renderParticipants() {
  participantsDiv.innerHTML = '';
  
  const selfDiv = document.createElement('div');
  selfDiv.className = 'participant';
  selfDiv.innerHTML = `
    <div class="participant-avatar" style="background: ${currentUserInfo.avatar}">
      ${currentUserInfo.name[0].toUpperCase()}
    </div>
    <div class="participant-name">${currentUserInfo.name} (你)</div>
  `;
  participantsDiv.appendChild(selfDiv);
  
  participants.forEach((user, id) => {
    const userDiv = document.createElement('div');
    userDiv.className = 'participant';
    userDiv.id = `participant-${id}`;
    userDiv.innerHTML = `
      <div class="participant-avatar" style="background: ${user.avatar}">
        ${user.name[0].toUpperCase()}
      </div>
      <div class="participant-name">${user.name}</div>
    `;
    participantsDiv.appendChild(userDiv);
  });
}

function addChatMessage(msg) {
  const time = new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const msgDiv = document.createElement('div');
  msgDiv.className = 'chat-message';
  msgDiv.innerHTML = `
    <div class="chat-message-header">
      <div class="chat-message-avatar" style="background: ${msg.avatar}">
        ${msg.name[0].toUpperCase()}
      </div>
      <span class="chat-message-name">${msg.name}</span>
      <span class="chat-message-time">${time}</span>
    </div>
    <div class="chat-message-text">${escapeHtml(msg.message)}</div>
  `;
  chatMessagesDiv.appendChild(msgDiv);
  chatMessagesDiv.scrollTop = chatMessagesDiv.scrollHeight;
}

function addSystemMessage(text) {
  const msgDiv = document.createElement('div');
  msgDiv.style.textAlign = 'center';
  msgDiv.style.color = '#999';
  msgDiv.style.fontSize = '12px';
  msgDiv.style.margin = '10px 0';
  msgDiv.textContent = text;
  chatMessagesDiv.appendChild(msgDiv);
  chatMessagesDiv.scrollTop = chatMessagesDiv.scrollHeight;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') sendMessage();
});

function sendMessage() {
  const message = chatInput.value.trim();
  if (message) {
    socket.emit('chat-message', currentRoomId, message);
    chatInput.value = '';
  }
}

leaveBtn.addEventListener('click', () => {
  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
  }
  peerConnections.forEach(pc => pc.close());
  peerConnections.clear();
  participants.clear();
  
  document.querySelectorAll('audio').forEach(audio => audio.remove());
  
  socket.disconnect();
  
  room.classList.add('hidden');
  lobby.classList.remove('hidden');
});
