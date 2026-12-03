package ws

import (
	"encoding/json"
	"github.com/rs/xid"
	"github.com/screego/server/ws/outgoing"
)

type voiceEvent struct {
	Action string
	SID    string
	Value  json.RawMessage
}

func init() { register("voice", func() Event { return &voiceEvent{} }) }

func (r *Room) leaveVoice(rooms *Rooms, id xid.ID) {
	u := r.Users[id]
	u.Voice = false
	u.Mic = false
	for sid, s := range r.Sessions {
		if !s.Voice || (s.Host != id && s.Client != id) {
			continue
		}
		for _, peer := range []xid.ID{s.Host, s.Client} {
			if member := r.Users[peer]; member != nil {
				member.WriteTimeout(outgoing.Voice{Action: "end", SID: sid.String()})
			}
		}
		r.closeSession(rooms, sid)
	}
}
func (r *Room) disableVoice(rooms *Rooms) {
	r.VoiceOpen = false
	for id, u := range r.Users {
		if u.Voice {
			r.leaveVoice(rooms, id)
		}
	}
}
func (e *voiceEvent) Execute(rooms *Rooms, current ClientInfo) error {
	r, err := rooms.CurrentRoom(current)
	if err != nil {
		return nil
	}
	u := r.Users[current.ID]
	switch e.Action {
	case "open", "close":
		if !u.Owner {
			return nil
		}
		if e.Action == "open" {
			r.VoiceOpen = true
		} else {
			r.disableVoice(rooms)
		}
	case "join":
		if !r.VoiceOpen || u.Voice {
			return nil
		}
		count := 0
		for _, member := range r.Users {
			if member.Voice {
				count++
			}
		}
		if count >= 4 {
			u.WriteTimeout(outgoing.Voice{Action: "notice", Notice: "语音房已满"})
			return nil
		}
		v4, v6, err := rooms.config.TurnIPProvider.Get()
		if err != nil {
			u.WriteTimeout(outgoing.Voice{Action: "notice", Notice: "暂时无法获取语音网络配置"})
			return nil
		}
		for id, member := range r.Users {
			if member.Voice {
				sid := xid.New()
				r.Sessions[sid] = &RoomSession{Voice: true, Host: u.ID, Client: id}
				sessionCreatedTotal.Inc()
				a, b := r.iceFor(rooms, sid, u.ID, id, v4, v6)
				member.WriteTimeout(outgoing.Voice{Action: "start", SID: sid.String(), ICE: b})
				u.WriteTimeout(outgoing.Voice{Action: "start", SID: sid.String(), Offerer: true, ICE: a})
			}
		}
		u.Voice = true
	case "leave":
		r.leaveVoice(rooms, u.ID)
	case "mic-on", "mic-off":
		if !u.Voice {
			return nil
		}
		u.Mic = e.Action == "mic-on"
	case "offer", "answer", "ice", "restart":
		sid, err := xid.FromString(e.SID)
		if err != nil {
			return nil
		}
		s := r.Sessions[sid]
		if !u.Voice || s == nil || !s.Voice {
			return nil
		}
		peer := s.Host
		if u.ID == s.Host {
			if e.Action == "answer" {
				return nil
			}
			peer = s.Client
		} else if u.ID != s.Client || e.Action == "offer" {
			return nil
		}
		r.Users[peer].WriteTimeout(outgoing.Voice{Action: e.Action, SID: e.SID, Value: e.Value})
		return nil
	default:
		return nil
	}
	r.notifyInfoChanged()
	return nil
}
