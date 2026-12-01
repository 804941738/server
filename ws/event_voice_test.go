package ws

import (
	"github.com/rs/xid"
	"github.com/screego/server/config"
	"github.com/screego/server/config/ipdns"
	"github.com/screego/server/ws/outgoing"
	"testing"
)

func TestRoomVoiceLifecycle(t *testing.T) {
	room := &Room{ID: "room", Mode: ConnectionLocal, Users: map[xid.ID]*User{}, Sessions: map[xid.ID]*RoomSession{}}
	rooms := &Rooms{Rooms: map[string]*Room{room.ID: room}, connected: map[xid.ID]string{}, config: config.Config{TurnIPProvider: &ipdns.Static{}}}
	var members []ClientInfo
	for i := 0; i < 5; i++ {
		id := xid.New()
		room.Users[id] = &User{ID: id, Owner: i == 0, _write: make(chan outgoing.Message, 100)}
		rooms.connected[id] = room.ID
		members = append(members, ClientInfo{ID: id})
	}
	act := func(i int, action string) {
		t.Helper()
		if err := (&voiceEvent{Action: action}).Execute(rooms, members[i]); err != nil {
			t.Fatal(err)
		}
	}
	act(1, "open")
	if room.VoiceOpen {
		t.Fatal("guest opened voice")
	}
	act(0, "open")
	for i := range members {
		act(i, "join")
		act(i, "join")
	}
	if len(room.Sessions) != 6 || room.Users[members[4].ID].Voice {
		t.Fatal("voice capacity or duplicate join")
	}
	screen := xid.New()
	room.Sessions[screen] = &RoomSession{Host: members[1].ID, Client: members[0].ID}
	if err := (&StopShare{}).Execute(rooms, members[1]); err != nil {
		t.Fatal(err)
	}
	if len(room.Sessions) != 6 || room.Sessions[screen] != nil {
		t.Fatal("stopshare interfered with voice")
	}
	room.Sessions[screen] = &RoomSession{Host: members[1].ID, Client: members[0].ID}
	act(1, "mic-on")
	act(1, "leave")
	if len(room.Sessions) != 4 || room.Users[members[1].ID].Mic {
		t.Fatal("leave cleanup")
	}
	act(0, "close")
	if room.VoiceOpen || len(room.Sessions) != 1 || room.Sessions[screen] == nil {
		t.Fatal("closing voice altered picture")
	}
}

func TestCreatorCanReopenVoiceAfterReconnect(t *testing.T) {
	rooms := NewRooms(nil, nil, config.Config{AuthMode: config.AuthModeAll, TurnIPProvider: &ipdns.Static{}})
	client := func(account string) ClientInfo {
		return ClientInfo{ID: xid.New(), Authenticated: account != "", AuthenticatedUser: account, Write: make(chan outgoing.Message, 100)}
	}
	original, guest := client("creator"), client("")
	create := &Create{ID: "persist", Mode: ConnectionLocal}
	if err := create.Execute(rooms, original); err != nil {
		t.Fatal(err)
	}
	join := &Join{ID: "persist", UserName: "creator"}
	if err := join.Execute(rooms, guest); err != nil {
		t.Fatal(err)
	}
	room := rooms.Rooms["persist"]
	open := &voiceEvent{Action: "open"}
	open.Execute(rooms, original)
	(&Disconnected{}).executeNoError(rooms, original)
	open.Execute(rooms, guest)
	if room.VoiceOpen || room.Users[guest.ID].Owner {
		t.Fatal("guest claimed creator privileges")
	}
	returner := client("creator")
	if err := join.Execute(rooms, returner); err != nil {
		t.Fatal(err)
	}
	open.Execute(rooms, returner)
	if !room.VoiceOpen || !room.Users[returner.ID].Owner {
		t.Fatal("returning creator cannot reopen voice")
	}
	next := client("creator")
	if err := join.Execute(rooms, next); err != nil {
		t.Fatal(err)
	}
	if room.Users[next.ID].Owner {
		t.Fatal("two owners")
	}
	(&Disconnected{}).executeNoError(rooms, returner)
	if !room.VoiceOpen || !room.Users[next.ID].Owner {
		t.Fatal("overlapping reconnect lost ownership")
	}
}
