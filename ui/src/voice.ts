type Signal = {
    action: string;
    sid: string;
    offerer?: boolean;
    ice?: RTCIceServer[];
    value?: RTCSessionDescriptionInit | RTCIceCandidateInit;
    notice?: string;
};

type Link = {
    pc: RTCPeerConnection;
    audio: HTMLAudioElement;
    sender?: RTCRtpSender;
    offerer: boolean;
    pending: RTCIceCandidateInit[];
    work: Promise<void>;
    timer?: number;
    retries: number;
};

export class VoiceSession {
    private links = new Map<string, Link>();
    private mic?: MediaStreamTrack;
    private generation = 0;
    private volume = 1;

    constructor(
        private ws: WebSocket,
        private notice: (s: string) => void
    ) {
        ws.addEventListener('message', this.receive);
    }

    send(action: string, sid?: string, value?: unknown) {
        if (this.ws.readyState === WebSocket.OPEN)
            this.ws.send(JSON.stringify({type: 'voice', payload: {action, sid, value}}));
    }

    private receive = (event: MessageEvent) => {
        const message = JSON.parse(event.data);
        if (message.type !== 'voice') return;
        const signal: Signal = message.payload;
        if (signal.action === 'notice') return this.notice(signal.notice ?? '');
        if (signal.action === 'end') return this.closeLink(signal.sid);
        if (signal.action === 'start') {
            try {
                this.start(signal);
            } catch {
                this.notice('无法建立语音连接，请重新加入');
            }
            return;
        }
        const link = this.links.get(signal.sid);
        if (!link) return;
        link.work = link.work
            .then(async () => {
                if (this.links.get(signal.sid) !== link) return;
                const pc = link.pc;
                if (signal.action === 'ice') {
                    const ice = signal.value as RTCIceCandidateInit;
                    if (pc.remoteDescription) await pc.addIceCandidate(ice);
                    else link.pending.push(ice);
                } else if (signal.action === 'restart' && link.offerer) {
                    await this.offer(signal.sid, link, true);
                } else if (signal.action === 'offer' || signal.action === 'answer') {
                    await pc.setRemoteDescription(signal.value as RTCSessionDescriptionInit);
                    for (const ice of link.pending.splice(0)) await pc.addIceCandidate(ice);
                    if (signal.action === 'offer') {
                        const transceiver = pc
                            .getTransceivers()
                            .find((t) => t.receiver.track.kind === 'audio');
                        if (!transceiver) throw new Error('Missing audio transceiver');
                        transceiver.direction = 'sendrecv';
                        link.sender = transceiver.sender;
                        await link.sender.replaceTrack(this.mic ?? null);
                        await pc.setLocalDescription(await pc.createAnswer());
                        this.send('answer', signal.sid, pc.localDescription);
                    }
                    await this.limitAudio(link);
                }
            })
            .catch(() => {
                if (this.links.has(signal.sid)) this.notice('语音协商失败，请退出语音后重新加入');
            });
    };

    private async limitAudio(link: Link) {
        if (!link.sender) return;
        const parameters = link.sender.getParameters();
        if (!parameters.encodings?.length) return;
        parameters.encodings[0].maxBitrate = 32000;
        try {
            await link.sender.setParameters(parameters);
        } catch {
            // Some browsers only support their negotiated audio bitrate.
        }
    }

    private async offer(sid: string, link: Link, restart = false) {
        if (link.pc.signalingState !== 'stable') return;
        await link.pc.setLocalDescription(await link.pc.createOffer({iceRestart: restart}));
        this.send('offer', sid, link.pc.localDescription);
    }

    private start(signal: Signal) {
        const sid = signal.sid;
        if (this.links.has(sid)) return;
        const pc = new RTCPeerConnection({
            iceServers: signal.ice,
            iceTransportPolicy:
                new URLSearchParams(location.search).get('forceTurn') === 'true' ? 'relay' : 'all',
        });
        const audio = new Audio();
        audio.volume = this.volume;
        const sender = signal.offerer
            ? pc.addTransceiver('audio', {direction: 'sendrecv'}).sender
            : undefined;
        const link: Link = {
            pc,
            sender,
            audio,
            offerer: !!signal.offerer,
            pending: [],
            work: Promise.resolve(),
            retries: 0,
        };
        this.links.set(sid, link);
        pc.ontrack = (e) => {
            audio.srcObject = new MediaStream([e.track]);
            void audio.play().catch(() => this.notice('请点击「播放语音」'));
        };
        pc.onicecandidate = (e) => {
            if (e.candidate) this.send('ice', sid, e.candidate);
        };
        pc.onconnectionstatechange = () => {
            window.clearTimeout(link.timer);
            if (pc.connectionState === 'connected') link.retries = 0;
            if (pc.connectionState !== 'failed' && pc.connectionState !== 'disconnected') return;
            const retry = () => {
                if (!this.links.has(sid) || pc.connectionState === 'connected') return;
                if (++link.retries > 3) return this.notice('语音连接中断，请退出语音后重新加入');
                if (link.offerer)
                    link.work = link.work.then(() => this.offer(sid, link, true)).catch(() => {});
                else this.send('restart', sid);
                link.timer = window.setTimeout(retry, 5000 * link.retries);
            };
            link.timer = window.setTimeout(retry, 4000);
        };
        if (sender)
            link.work = sender
                .replaceTrack(this.mic ?? null)
                .then(() => (link.offerer ? this.offer(sid, link) : undefined))
                .catch(() => this.notice('音频连接初始化失败'));
    }

    async toggleMic() {
        if (this.mic) {
            this.stopMic();
            return;
        }
        const generation = ++this.generation;
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true},
            });
            const track = stream.getAudioTracks()[0];
            if (generation !== this.generation) {
                track.stop();
                return;
            }
            this.mic = track;
            track.onended = () => this.stopMic();
            await Promise.all(
                [...this.links.values()].map((link) => link.sender?.replaceTrack(track))
            );
            if (generation === this.generation) this.send('mic-on');
        } catch {
            if (generation === this.generation) {
                this.stopMic();
                this.notice('开麦失败，请检查浏览器权限后重试');
            }
        }
    }

    private stopMic() {
        this.generation++;
        if (!this.mic) return;
        this.mic.stop();
        this.mic = undefined;
        for (const link of this.links.values())
            void link.sender?.replaceTrack(null).catch(() => {});
        this.send('mic-off');
    }
    play() {
        for (const {audio} of this.links.values())
            if (audio.srcObject) void audio.play().catch(() => this.notice('语音播放失败'));
    }
    setVolume(value: number) {
        this.volume = value;
        for (const {audio} of this.links.values()) audio.volume = value;
    }
    private closeLink(sid: string) {
        const link = this.links.get(sid);
        if (!link) return;
        this.links.delete(sid);
        window.clearTimeout(link.timer);
        link.pc.close();
        link.audio.pause();
        link.audio.srcObject = null;
    }
    reset() {
        this.stopMic();
        for (const sid of this.links.keys()) this.closeLink(sid);
    }
    dispose() {
        this.ws.removeEventListener('message', this.receive);
        this.reset();
    }
}
