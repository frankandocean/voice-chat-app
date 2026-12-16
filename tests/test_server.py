import unittest

from server import app, socketio, users


class VoiceChatServerTests(unittest.TestCase):
    def setUp(self):
        users.clear()
        self.clients = []

    def tearDown(self):
        for client in self.clients:
            if client.is_connected():
                client.disconnect()
        users.clear()

    def connect(self):
        client = socketio.test_client(app)
        self.assertTrue(client.is_connected())
        self.clients.append(client)
        return client

    def join(self, client, name, room_id="ROOM1", avatar="#FF6B6B"):
        client.emit(
            "join-room",
            {
                "roomId": room_id,
                "userInfo": {"name": name, "avatar": avatar},
            },
        )

    @staticmethod
    def named_events(client, name):
        return [event for event in client.get_received() if event["name"] == name]

    @staticmethod
    def sid_of(name):
        return next(sid for sid, user in users.items() if user["name"] == name)

    def test_index_and_static_assets_are_served_from_public(self):
        client = app.test_client()
        page = client.get("/")
        try:
            self.assertEqual(page.status_code, 200)
            self.assertIn("多人音频连麦", page.get_data(as_text=True))
        finally:
            page.close()
        for path in ("/static/app.js", "/static/style.css"):
            with self.subTest(path=path):
                response = client.get(path)
                try:
                    self.assertEqual(response.status_code, 200)
                finally:
                    response.close()

    def test_join_lists_existing_members_and_announces_newcomer(self):
        alice = self.connect()
        self.join(alice, "Alice")
        room_users = self.named_events(alice, "room-users")
        self.assertEqual(room_users[-1]["args"], [[]])

        bob = self.connect()
        self.join(bob, "Bob", avatar="#4ECDC4")
        bob_room_users = self.named_events(bob, "room-users")[-1]["args"][0]
        self.assertEqual(len(bob_room_users), 1)
        alice_id = self.sid_of("Alice")
        self.assertEqual(
            bob_room_users[0],
            {"id": alice_id, "name": "Alice", "avatar": "#FF6B6B"},
        )
        self.assertNotIn("room_id", bob_room_users[0])

        joined = self.named_events(alice, "user-joined")
        self.assertEqual(len(joined), 1)
        self.assertEqual(
            joined[0]["args"][0],
            {"id": self.sid_of("Bob"), "name": "Bob", "avatar": "#4ECDC4"},
        )
        self.assertEqual(self.named_events(bob, "user-joined"), [])

    def test_join_rejects_invalid_payloads(self):
        client = self.connect()
        invalid_payloads = [
            "not-a-dict",
            {"roomId": "bad room", "userInfo": {"name": "Alice", "avatar": "#FF6B6B"}},
            {"roomId": "x" * 33, "userInfo": {"name": "Alice", "avatar": "#FF6B6B"}},
            {"roomId": "ROOM1", "userInfo": {"name": "  ", "avatar": "#FF6B6B"}},
            {"roomId": "ROOM1", "userInfo": {"name": "x" * 25, "avatar": "#FF6B6B"}},
            {"roomId": "ROOM1", "userInfo": {"name": "Al\nice", "avatar": "#FF6B6B"}},
            {"roomId": "ROOM1", "userInfo": {"name": "Alice", "avatar": "red;background:url(x)"}},
            {"roomId": "ROOM1", "userInfo": {"name": "Alice"}},
        ]
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                client.emit("join-room", payload)
                errors = self.named_events(client, "join-error")
                self.assertEqual(len(errors), 1)
                self.assertTrue(errors[0]["args"][0])
                self.assertEqual(users, {})

    def test_chat_uses_server_side_sender_identity_and_room(self):
        alice = self.connect()
        self.join(alice, "Alice")
        bob = self.connect()
        self.join(bob, "Bob", avatar="#4ECDC4")
        alice.get_received()
        bob.get_received()

        alice.emit("chat-message", "<b>hello</b> from alice")
        for client in (alice, bob):
            messages = self.named_events(client, "chat-message")
            self.assertEqual(len(messages), 1)
            payload = messages[0]["args"][0]
            self.assertEqual(payload["id"], self.sid_of("Alice"))
            self.assertEqual(payload["name"], "Alice")
            self.assertEqual(payload["avatar"], "#FF6B6B")
            self.assertEqual(payload["message"], "<b>hello</b> from alice")
            self.assertIsInstance(payload["timestamp"], int)

        # 客户端只能提交消息正文，无法伪造发送者、房间或时间戳。
        bob.emit("chat-message", {"message": "spoofed", "name": "Mallory", "room": "OTHER"})
        bob.emit("chat-message", "   ")
        bob.emit("chat-message", "x" * 501)
        bob.emit("chat-message", 123)
        for client in (alice, bob):
            self.assertEqual(self.named_events(client, "chat-message"), [])

    def test_signaling_is_relayed_only_within_same_room(self):
        alice = self.connect()
        self.join(alice, "Alice")
        bob = self.connect()
        self.join(bob, "Bob")
        alice.get_received()
        bob.get_received()

        eve = self.connect()
        self.join(eve, "Eve", room_id="ROOM2")
        eve.get_received()
        bob_id = self.sid_of("Bob")
        eve_id = self.sid_of("Eve")

        offer = {"type": "offer", "sdp": "fake-offer"}
        alice.emit("offer", bob_id, offer)
        relayed = self.named_events(bob, "offer")
        self.assertEqual(len(relayed), 1)
        self.assertEqual(relayed[0]["args"], [self.sid_of("Alice"), offer])

        # 不同房间、无效目标和非法载荷都不会被转发。
        alice.emit("offer", eve_id, offer)
        alice.emit("candidate", bob_id, "not-an-object")
        alice.emit("answer", "missing-user", {"type": "answer", "sdp": "x"})
        self.assertEqual(self.named_events(eve, "offer"), [])
        self.assertEqual(self.named_events(bob, "candidate"), [])

        malformed_offer = self.named_events(bob, "offer")
        alice.emit("offer", bob_id, "not-an-object")
        self.assertEqual(self.named_events(bob, "offer"), malformed_offer)

    def test_rejoining_leaves_old_room_and_notifies_its_members(self):
        alice = self.connect()
        self.join(alice, "Alice")
        bob = self.connect()
        self.join(bob, "Bob")
        alice.get_received()
        bob.get_received()

        alice_id = self.sid_of("Alice")
        self.join(alice, "Alice", room_id="ROOM2")

        left = self.named_events(bob, "user-left")
        self.assertEqual([event["args"] for event in left], [[alice_id]])
        self.assertEqual(users[alice_id]["room_id"], "ROOM2")
        alice.get_received()
        bob.get_received()

        alice.emit("chat-message", "only for the new room")
        self.assertEqual(self.named_events(alice, "chat-message")[0]["args"][0]["message"], "only for the new room")
        self.assertEqual(self.named_events(bob, "chat-message"), [])

    def test_disconnect_removes_user_and_notifies_room(self):
        alice = self.connect()
        self.join(alice, "Alice")
        bob = self.connect()
        self.join(bob, "Bob")
        alice.get_received()
        bob.get_received()

        bob_id = self.sid_of("Bob")
        bob.disconnect()
        left = self.named_events(alice, "user-left")
        self.assertEqual([event["args"] for event in left], [[bob_id]])
        self.assertNotIn(bob_id, users)
        self.assertEqual(len(users), 1)


if __name__ == "__main__":
    unittest.main()
