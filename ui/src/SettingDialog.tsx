import React from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    TextField,
    DialogActions,
    Button,
    Autocomplete,
    Box,
} from '@mui/material';
import {
    CodecBestQuality,
    CodecDefault,
    codecName,
    loadSettings,
    PreferredCodec,
    Settings,
    VideoDisplayMode,
} from './settings';
import {NumberField} from './NumberField';

export interface SettingDialogProps {
    open: boolean;
    setOpen: (open: boolean) => void;
    updateName: (s: string) => void;
    saveSettings: (s: Settings) => void;
}

const getAvailableCodecs = (): PreferredCodec[] => {
    if ('getCapabilities' in RTCRtpSender) {
        return RTCRtpSender.getCapabilities('video')?.codecs ?? [];
    }
    return [];
};

const NativeCodecs = getAvailableCodecs();

export const SettingDialog = ({open, setOpen, updateName, saveSettings}: SettingDialogProps) => {
    const [settingsInput, setSettingsInput] = React.useState(loadSettings);

    const [inputs, setInputs] = React.useState<MediaDeviceInfo[]>([]);
    const [deviceError, setDeviceError] = React.useState('');
    const listInputs = async () => {
        try {
            // Device labels are only available after the user grants permission.
            const permission = await navigator.mediaDevices.getUserMedia({audio: true});
            permission.getTracks().forEach((track) => track.stop());
            setInputs(
                (await navigator.mediaDevices.enumerateDevices()).filter(
                    (d) =>
                        d.kind === 'audioinput' &&
                        d.deviceId &&
                        d.deviceId !== 'default' &&
                        d.deviceId !== 'communications'
                )
            );
            setDeviceError('');
        } catch {
            setDeviceError('无法读取输入设备，请检查浏览器权限。');
        }
    };

    const doSubmit = () => {
        saveSettings(settingsInput);
        updateName(settingsInput.name ?? '');
        setOpen(false);
    };

    const {name, preferCodec, displayMode, framerate, width, height} = settingsInput;

    return (
        <Dialog open={open} onClose={() => setOpen(false)} maxWidth={'xs'} fullWidth>
            <DialogTitle>Settings</DialogTitle>
            <DialogContent>
                <form onSubmit={doSubmit}>
                    <Box sx={{paddingBottom: 1}}>
                        <TextField
                            autoFocus
                            margin="dense"
                            label="Username"
                            value={name}
                            onChange={(e) =>
                                setSettingsInput((c) => ({...c, name: e.target.value}))
                            }
                            fullWidth
                        />
                    </Box>
                    <Box sx={{paddingY: 1}}>
                        <label>
                            共享原声来源（下次共享生效）
                            <select
                                value={settingsInput.programAudioInput ?? ''}
                                onChange={(e) =>
                                    setSettingsInput((c) => ({
                                        ...c,
                                        programAudioInput: e.target.value,
                                    }))
                                }
                            >
                                <option value="">浏览器共享选择器</option>
                                {settingsInput.programAudioInput &&
                                    !inputs.some(
                                        (d) => d.deviceId === settingsInput.programAudioInput
                                    ) && (
                                        <option value={settingsInput.programAudioInput}>
                                            已保存的独立输入
                                        </option>
                                    )}
                                {inputs.map((d) => (
                                    <option key={d.deviceId} value={d.deviceId}>
                                        {d.label || '音频输入'}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <Button type="button" onClick={listInputs}>
                            列出独立输入
                        </Button>
                        <div>窗口和整屏都可选择仅含游戏声音的虚拟输入。房间麦克风单独使用。</div>
                        {deviceError && <div role="status">{deviceError}</div>}
                    </Box>
                    {NativeCodecs.length > 0 ? (
                        <Box sx={{paddingY: 1}}>
                            <Autocomplete<PreferredCodec>
                                options={[CodecBestQuality, CodecDefault, ...NativeCodecs]}
                                getOptionLabel={({mimeType, sdpFmtpLine}) =>
                                    codecName(mimeType) + (sdpFmtpLine ? ` (${sdpFmtpLine})` : '')
                                }
                                value={preferCodec}
                                isOptionEqualToValue={(a, b) =>
                                    a.mimeType === b.mimeType && a.sdpFmtpLine === b.sdpFmtpLine
                                }
                                fullWidth
                                onChange={(_, value) =>
                                    setSettingsInput((c) => ({
                                        ...c,
                                        preferCodec: value ?? undefined,
                                    }))
                                }
                                renderInput={(params) => (
                                    <TextField {...params} label="Preferred Codec" />
                                )}
                            />
                        </Box>
                    ) : undefined}
                    <Box sx={{paddingTop: 1}}>
                        <Autocomplete<VideoDisplayMode>
                            options={Object.values(VideoDisplayMode)}
                            onChange={(_, value) =>
                                setSettingsInput((c) => ({
                                    ...c,
                                    displayMode: value ?? VideoDisplayMode.FitToWindow,
                                }))
                            }
                            value={displayMode}
                            fullWidth
                            renderInput={(params) => <TextField {...params} label="Display Mode" />}
                        />
                    </Box>
                    <Box sx={{paddingTop: 1}}>
                        <NumberField
                            label="FrameRate"
                            min={1}
                            onChange={(framerate) => setSettingsInput((c) => ({...c, framerate}))}
                            value={framerate}
                            fullWidth
                        />
                    </Box>
                    <Box sx={{paddingTop: 1, display: 'flex', gap: 1}}>
                        <NumberField
                            label="Max Width (px)"
                            helperText="0 = unlimited"
                            min={0}
                            onChange={(width) => setSettingsInput((c) => ({...c, width}))}
                            value={width}
                            fullWidth
                        />
                        <NumberField
                            label="Max Height (px)"
                            helperText="0 = unlimited"
                            min={0}
                            onChange={(height) => setSettingsInput((c) => ({...c, height}))}
                            value={height}
                            fullWidth
                        />
                    </Box>
                </form>
            </DialogContent>
            <DialogActions>
                <Button onClick={() => setOpen(false)} color="primary">
                    Cancel
                </Button>
                <Button onClick={doSubmit} color="primary">
                    Save
                </Button>
            </DialogActions>
        </Dialog>
    );
};
