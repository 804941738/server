import React from 'react';
import {ConnectedRoom} from './useRoom';
import {VoiceSession} from './voice';

export function VoiceControls({room}: {room: ConnectedRoom}) {
    const me = room.users.find((user) => user.you);
    const voice = React.useRef<VoiceSession | null>(null);
    const [notice, setNotice] = React.useState('');
    React.useEffect(() => {
        const session = new VoiceSession(room.ws, setNotice);
        voice.current = session;
        return () => {
            session.dispose();
            voice.current = null;
        };
    }, [room.ws]);
    React.useEffect(() => {
        if (!me?.voice) voice.current?.reset();
    }, [me?.voice]);
    return (
        <details
            style={{
                position: 'absolute',
                top: 8,
                right: 8,
                zIndex: 5,
                background: '#222',
                color: 'white',
                padding: '0.5rem',
                maxWidth: '85vw',
            }}
        >
            <summary>房间语音 · {room.users.filter((user) => user.voice).length}/4</summary>
            {me?.owner && (
                <button onClick={() => voice.current?.send(room.voiceOpen ? 'close' : 'open')}>
                    {room.voiceOpen ? '关闭房间语音' : '开启房间语音'}
                </button>
            )}
            {room.voiceOpen ? (
                <button
                    onClick={() => {
                        setNotice('');
                        if (me?.voice) voice.current?.reset();
                        voice.current?.send(me?.voice ? 'leave' : 'join');
                    }}
                >
                    {me?.voice ? '退出语音' : '加入语音'}
                </button>
            ) : (
                <span>语音未开启</span>
            )}
            {me?.voice && (
                <div>
                    <button onClick={() => void voice.current?.toggleMic()}>
                        {me.mic ? '静音' : '开麦'}
                    </button>
                    <button onClick={() => voice.current?.play()}>播放语音</button>
                    <label>
                        语音音量
                        <input
                            type="range"
                            min="0"
                            max="1"
                            step=".05"
                            defaultValue="1"
                            onChange={(e) => voice.current?.setVolume(Number(e.target.value))}
                        />
                    </label>
                    {room.users
                        .filter((u) => u.voice)
                        .map((u) => (
                            <div key={u.id}>
                                {u.name} · {u.mic ? '已开麦' : '已静音'}
                            </div>
                        ))}
                </div>
            )}
            <div role="status">{notice}</div>
        </details>
    );
}
