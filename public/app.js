const AVATAR_COLORS = new Set([
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD',
]);
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_NAME_LENGTH = 24;
const MAX_MESSAGE_LENGTH = 500;

let socket = null;
let localStream = null;
const peerConnections = new Map();
const pendingCandidates = new Map();
const participants = new Map();
let currentRoomId = null;
let currentUserInfo = null;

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

function safeColor(color) {
  return AVATAR_COLORS.has(color) ? color : '#667eea';
}

function getInitial(name) {
  const characters = Array.from(String(name || '').trim());
  return characters.length > 0 ? characters[0].toUpperCase() : '?';
}

function createAvatar(className, name, color) {
  const avatar = document.createElement('div');
  avatar.className = className;
  avatar.style.background = safeColor(color);
  avatar.textContent = getInitial(name);
  return avatar;
}

function normalizeParticipant(user) {
  if (!user || typeof user.id !== 'string' || typeof user.name !== 'string') {
    return null;
  }
  return { id: user.id, name: user.name, avatar: safeColor(user.avatar) };
}

function createPeerConnection(userId, isOffer) {
  if (peerConnections.has(userId)) {
    closePeerConnection(userId);
  }

  const pc = new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' }
    ]
  });

  peerConnections.set(userId, pc);
  pendingCandidates.set(userId, []);

  localStream.getTracks().forEach(track => {
    pc.addTrack(track, localStream);
  });

  pc.onicecandidate = (event) => {
    if (event.candidate && socket) {
      const candidate = event.candidate.toJSON ? event.candidate.toJSON() : event.candidate;
      socket.emit('candidate', userId, candidate);
    }
  };

  pc.ontrack = (event) => {
    const oldAudio = document.getElementById(`audio-${userId}`);
    if (oldAudio) oldAudio.remove();

    const audio = document.createElement('audio');
    audio.id = `audio-${userId}`;
    audio.dataset.remoteAudio = 'true';
    audio.autoplay = true;
    audio.srcObject = event.streams[0];
    document.body.appendChild(audio);
    audio.play().catch(err => console.warn('远端音频播放失败:', err));
  };

  if (isOffer) {
    (async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (socket) {
          socket.emit('offer', userId, {
            type: pc.localDescription.type,
            sdp: pc.localDescription.sdp,
          });
        }
      } catch (err) {
        console.error('创建 offer 失败:', err);
      }
    })();
  }
}

function closePeerConnection(userId) {
  const pc = peerConnections.get(userId);
  if (pc) {
    pc.close();
    peerConnections.delete(userId);
  }
  pendingCandidates.delete(userId);
  const audio = document.getElementById(`audio-${userId}`);
  if (audio) audio.remove();
}

async function flushPendingCandidates(userId, pc) {
  const queued = pendingCandidates.get(userId) || [];
  pendingCandidates.delete(userId);
  for (const candidate of queued) {
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (err) {
      console.error('添加 ICE 候选失败:', err);
    }
  }
}

function connectToRoom() {
  socket = io();

  socket.on('room-users', (users) => {
    if (!Array.isArray(users)) return;
    users.forEach(rawUser => {
      const user = normalizeParticipant(rawUser);
      if (!user) return;
      participants.set(user.id, user);
      if (!peerConnections.has(user.id)) {
        createPeerConnection(user.id, true);
      }
    });
    renderParticipants();
  });

  socket.on('user-joined', (rawUser) => {
    const user = normalizeParticipant(rawUser);
    if (!user) return;
    participants.set(user.id, user);
    if (!peerConnections.has(user.id)) {
      createPeerConnection(user.id, false);
    }
    renderParticipants();
    addSystemMessage(`${user.name} 加入了房间`);
  });

  socket.on('user-left', (userId) => {
    const user = participants.get(userId);
    if (user) {
      addSystemMessage(`${user.name} 离开了房间`);
    }
    participants.delete(userId);
    closePeerConnection(userId);
    renderParticipants();
  });

  socket.on('join-error', (message) => {
    alert(typeof message === 'string' ? message : '加入房间失败');
    leaveRoom();
  });

  socket.on('connect_error', (err) => {
    console.error('信令服务器连接失败:', err);
    addSystemMessage('信令服务器连接失败，请确认服务已启动');
  });

  socket.on('offer', async (fromId, offer) => {
    let pc = peerConnections.get(fromId);
    if (!pc) {
      if (!participants.has(fromId)) return;
      createPeerConnection(fromId, false);
      pc = peerConnections.get(fromId);
    }
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await flushPendingCandidates(fromId, pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (socket) {
        socket.emit('answer', fromId, {
          type: pc.localDescription.type,
          sdp: pc.localDescription.sdp,
        });
      }
    } catch (err) {
      console.error('处理 offer 失败:', err);
    }
  });

  socket.on('answer', async (fromId, answer) => {
    const pc = peerConnections.get(fromId);
    if (!pc) return;
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(answer));
      await flushPendingCandidates(fromId, pc);
    } catch (err) {
      console.error('处理 answer 失败:', err);
    }
  });

  socket.on('candidate', (fromId, candidate) => {
    const pc = peerConnections.get(fromId);
    if (!pc) return;
    if (pc.remoteDescription) {
      pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(err => {
        console.error('添加 ICE 候选失败:', err);
      });
      return;
    }
    if (!pendingCandidates.has(fromId)) pendingCandidates.set(fromId, []);
    pendingCandidates.get(fromId).push(candidate);
  });

  socket.on('chat-message', (msg) => {
    if (msg) addChatMessage(msg);
  });

  socket.emit('join-room', {
    roomId: currentRoomId,
    userInfo: currentUserInfo,
  });
}

joinBtn.addEventListener('click', async () => {
  const name = usernameInput.value.trim();
  if (!name) {
    alert('请输入昵称');
    return;
  }
  if (Array.from(name).length > MAX_NAME_LENGTH) {
    alert(`昵称不能超过 ${MAX_NAME_LENGTH} 个字符`);
    return;
  }

  const roomId = roomIdInput.value.trim() || generateRoomId();
  if (!ROOM_ID_PATTERN.test(roomId)) {
    alert('房间号只能包含 1-32 个字母、数字、下划线或连字符');
    return;
  }

  joinBtn.disabled = true;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    currentRoomId = roomId;
    currentUserInfo = { name: name, avatar: safeColor(selectedColor) };
    connectToRoom();

    lobby.classList.add('hidden');
    room.classList.remove('hidden');
    displayRoomId.textContent = currentRoomId;
    renderParticipants();
  } catch (err) {
    console.error('加入房间失败:', err);
    alert('无法访问麦克风或加入房间失败，请检查权限设置');
    leaveRoom();
  } finally {
    joinBtn.disabled = false;
  }
});

function renderParticipants() {
  if (!currentUserInfo) return;
  participantsDiv.replaceChildren();

  const selfDiv = document.createElement('div');
  selfDiv.className = 'participant';
  selfDiv.appendChild(createAvatar('participant-avatar', currentUserInfo.name, currentUserInfo.avatar));
  const selfName = document.createElement('div');
  selfName.className = 'participant-name';
  selfName.textContent = `${currentUserInfo.name} (你)`;
  selfDiv.appendChild(selfName);
  participantsDiv.appendChild(selfDiv);

  participants.forEach((user, id) => {
    const userDiv = document.createElement('div');
    userDiv.className = 'participant';
    userDiv.id = `participant-${id}`;
    userDiv.appendChild(createAvatar('participant-avatar', user.name, user.avatar));
    const userName = document.createElement('div');
    userName.className = 'participant-name';
    userName.textContent = user.name;
    userDiv.appendChild(userName);
    participantsDiv.appendChild(userDiv);
  });
}

function addChatMessage(msg) {
  const timestamp = Number(msg.timestamp);
  const time = Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '';
  const name = typeof msg.name === 'string' ? msg.name : '';
  const text = typeof msg.message === 'string' ? msg.message : '';

  const msgDiv = document.createElement('div');
  msgDiv.className = 'chat-message';

  const header = document.createElement('div');
  header.className = 'chat-message-header';
  header.appendChild(createAvatar('chat-message-avatar', name, msg.avatar));

  const nameSpan = document.createElement('span');
  nameSpan.className = 'chat-message-name';
  nameSpan.textContent = name;
  header.appendChild(nameSpan);

  const timeSpan = document.createElement('span');
  timeSpan.className = 'chat-message-time';
  timeSpan.textContent = time;
  header.appendChild(timeSpan);

  const textDiv = document.createElement('div');
  textDiv.className = 'chat-message-text';
  textDiv.textContent = text;

  msgDiv.appendChild(header);
  msgDiv.appendChild(textDiv);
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

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    sendMessage();
  }
});

function sendMessage() {
  const message = chatInput.value.trim();
  if (!message) return;
  if (Array.from(message).length > MAX_MESSAGE_LENGTH) {
    alert(`消息不能超过 ${MAX_MESSAGE_LENGTH} 个字符`);
    return;
  }
  if (!socket || !socket.connected) {
    addSystemMessage('当前未连接到聊天服务器');
    return;
  }
  socket.emit('chat-message', message);
  chatInput.value = '';
}

function leaveRoom() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }

  peerConnections.forEach(pc => pc.close());
  peerConnections.clear();
  pendingCandidates.clear();
  participants.clear();
  document.querySelectorAll('audio[data-remote-audio]').forEach(audio => audio.remove());

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }

  chatMessagesDiv.replaceChildren();
  room.classList.add('hidden');
  lobby.classList.remove('hidden');
  displayRoomId.textContent = '';
  currentRoomId = null;
  currentUserInfo = null;
}

leaveBtn.addEventListener('click', leaveRoom);
