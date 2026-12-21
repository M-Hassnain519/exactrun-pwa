import {
  PauseCircle,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CountdownDuration,
  SplitAlertCueMode,
  SplitAlertInterval,
} from '../utils/feedback';
import {
  Button,
  Dialog,
  Divider,
  SegmentedControl,
  ToggleButton,
} from './ui';

interface RunSettingsModalProps {
  countdownSec: CountdownDuration;
  onSelectCountdownSec: (sec: CountdownDuration) => void;
  autoPauseEnabled: boolean;
  onToggleAutoPause: () => void;
  voiceAlertsEnabled: boolean;
  onToggleVoiceAlerts: () => void;
  splitAlertInterval: SplitAlertInterval;
  onSelectSplitAlertInterval: (interval: SplitAlertInterval) => void;
  splitAlertCueMode: SplitAlertCueMode;
  onSelectSplitAlertCueMode: (mode: SplitAlertCueMode) => void;
  onClose: () => void;
}

const COUNTDOWN_OPTIONS: Array<{ label: string; value: CountdownDuration }> = [
  { label: 'Off', value: 0 },
  { label: '3s', value: 3 },
  { label: '5s', value: 5 },
];

const INTERVAL_OPTIONS: Array<{ label: string; value: SplitAlertInterval }> = [
  { label: '500m', value: '500m' },
  { label: '1 km', value: '1km' },
];

const CUE_MODE_OPTIONS: Array<{ label: string; value: SplitAlertCueMode }> = [
  { label: 'Voice Cue', value: 'voice' },
  { label: 'Beep + Vibrate', value: 'beep_vibrate' },
  { label: 'Vibrate Only', value: 'vibrate' },
];

export function RunSettingsModal({
  countdownSec,
  onSelectCountdownSec,
  autoPauseEnabled,
  onToggleAutoPause,
  voiceAlertsEnabled,
  onToggleVoiceAlerts,
  splitAlertInterval,
  onSelectSplitAlertInterval,
  splitAlertCueMode,
  onSelectSplitAlertCueMode,
  onClose,
}: RunSettingsModalProps) {
  return (
    <Dialog
      title="Run Settings"
      subtitle="Countdown, auto-pause, and split alerts."
      ariaLabel="Run Settings"
      closeLabel="Close run settings"
      icon={<SlidersHorizontal className="h-5 w-5" />}
      maxWidth="xl"
      onClose={onClose}
      bodyClassName="space-y-5 px-5 py-5"
      footer={
        <Button variant="primary" size="md" onClick={onClose} className="px-6">
          Done
        </Button>
      }
    >
      {/* Start Countdown */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-sm font-semibold text-er-primary">
            Start Countdown
          </span>
          <span className="er-caption">Delay before recording begins</span>
        </div>
        <SegmentedControl
          ariaLabel="Start Countdown"
          options={COUNTDOWN_OPTIONS}
          value={countdownSec}
          onChange={onSelectCountdownSec}
          size="sm"
        />
      </div>

      <Divider />

      {/* Auto-Pause */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-sm font-semibold text-er-primary">
            Auto-Pause
          </span>
          <span className="er-caption">
            {autoPauseEnabled
              ? 'Pauses after 10s stopped'
              : 'Off for timed/benchmark runs'}
          </span>
        </div>
        <ToggleButton
          pressed={autoPauseEnabled}
          onToggle={onToggleAutoPause}
          icon={<PauseCircle className="h-4 w-4" />}
        >
          {autoPauseEnabled ? 'On' : 'Off'}
        </ToggleButton>
      </div>

      <Divider />

      {/* Split & Goal Alerts */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-er-primary">
            Split &amp; Goal Alerts
          </span>
          <div className="flex items-center gap-2">
            <SegmentedControl
              ariaLabel="Split alert interval"
              options={INTERVAL_OPTIONS}
              value={splitAlertInterval}
              onChange={onSelectSplitAlertInterval}
              size="sm"
            />

            <ToggleButton
              pressed={voiceAlertsEnabled}
              onToggle={onToggleVoiceAlerts}
              icon={
                voiceAlertsEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )
              }
            >
              {voiceAlertsEnabled ? 'On' : 'Off'}
            </ToggleButton>
          </div>
        </div>

        {voiceAlertsEnabled && (
          <SegmentedControl
            ariaLabel="Split alert cue mode"
            options={CUE_MODE_OPTIONS}
            value={splitAlertCueMode}
            onChange={onSelectSplitAlertCueMode}
            size="sm"
            fullWidth
          />
        )}
      </div>
    </Dialog>
  );
}
