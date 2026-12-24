import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  buildDefaultRestoreSelection,
  computeBackupRestorePreview,
  MAX_BACKUP_FILE_BYTES,
  parseAndValidateExactRunBackup,
  type BackupRestoreCurrentState,
  type BackupRestoreSelection,
  type ParsedExactRunBackup,
} from '../utils/backupRestore';
import { Button, Card, Dialog, InfoChip, SectionHeader } from './ui';

interface BackupRestoreCardProps {
  activeUid: string | null;
  currentState: BackupRestoreCurrentState;
  onExportBackup: () => void;
  onConfirmRestore: (
    backup: ParsedExactRunBackup,
    selection: BackupRestoreSelection
  ) => void;
}

export function BackupRestoreCard({
  activeUid,
  currentState,
  onExportBackup,
  onConfirmRestore,
}: BackupRestoreCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pendingBackup, setPendingBackup] = useState<ParsedExactRunBackup | null>(null);
  const [selection, setSelection] = useState<BackupRestoreSelection | null>(null);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setErrorMsg('File is too large. ExactRun backups must be under 5 MB.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseAndValidateExactRunBackup(text);
      if (!parsed.backup) {
        setErrorMsg(parsed.error);
        return;
      }
      setPendingBackup(parsed.backup);
      setSelection(buildDefaultRestoreSelection(parsed.backup));
    } catch {
      setErrorMsg('Could not read the selected file.');
    }
  };

  const preview =
    pendingBackup && selection
      ? computeBackupRestorePreview(pendingBackup, currentState, activeUid)
      : null;

  const hasSelectedAny = Boolean(
    selection &&
      (selection.restoreRuns ||
        selection.restoreProfile ||
        selection.restoreScheduleAndPlans ||
        selection.restoreCustomWorkouts ||
        selection.restoreCoachChat ||
        selection.restorePrivacy)
  );

  const toggleKey = (key: keyof BackupRestoreSelection) => {
    setSelection((prev) => (prev ? { ...prev, [key]: !prev[key] } : prev));
  };

  const handleConfirm = () => {
    if (!pendingBackup || !selection || !hasSelectedAny) return;
    onConfirmRestore(pendingBackup, selection);
    setPendingBackup(null);
    setSelection(null);
    setSuccessMsg('Backup merged safely. Existing local records were preserved.');
    window.setTimeout(() => setSuccessMsg(null), 5000);
  };

  const formatExportDate = (iso: string | null) => {
    if (!iso) return 'Unknown date';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Unknown date';
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <Card as="section" aria-label="Backup and restore" padding="md" className="space-y-4 sm:p-5">
      <SectionHeader
        title="Backup & Restore"
        description="Export a full JSON snapshot or safely merge an existing ExactRun backup without deleting local history."
        icon={<DatabaseBackup className="h-4.5 w-4.5 text-er-brand-soft-fg" />}
      />

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <Button
          variant="outline"
          size="md"
          onClick={onExportBackup}
          className="min-h-[44px] w-full sm:w-auto"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Export Backup (JSON)</span>
        </Button>

        <Button
          variant="secondary"
          size="md"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[44px] w-full sm:w-auto"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>Import / Restore Backup</span>
        </Button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={(e) => void handleFileChange(e)}
          className="sr-only"
          aria-label="Choose ExactRun backup JSON file"
        />
      </div>

      {errorMsg && (
        <p className="text-xs font-medium text-er-error-fg" role="alert">
          {errorMsg}
        </p>
      )}
      {successMsg && (
        <p
          className="inline-flex items-center gap-1.5 text-xs font-medium text-er-success-fg"
          role="status"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </p>
      )}

      <p className="er-caption flex items-start gap-1.5">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-er-brand-soft-fg" aria-hidden="true" />
        <span>
          Restore validates the file schema, isolates accounts, previews exact changes, and never deletes your existing runs or plans.
        </span>
      </p>

      {pendingBackup && selection && preview && (
        <Dialog
          title="Review Backup Restore"
          subtitle={`Exported ${formatExportDate(pendingBackup.exportedAtIso)} · ${
            pendingBackup.format === 'exactrun-v2' ? 'Full Backup (v2)' : 'Runs Backup (v1)'
          }`}
          icon={<Upload className="h-5 w-5 text-er-brand-soft-fg" />}
          maxWidth="md"
          onClose={() => {
            setPendingBackup(null);
            setSelection(null);
          }}
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPendingBackup(null);
                  setSelection(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!hasSelectedAny}
                onClick={handleConfirm}
              >
                Confirm &amp; Merge Backup
              </Button>
            </div>
          }
        >
          <div className="space-y-3.5 text-xs">
            {preview.hasAccountMismatch && preview.mismatchLabel && (
              <div className="flex items-start gap-2 rounded-er-sm border border-er-warning-border bg-er-warning-bg px-3 py-2 text-er-warning-fg">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{preview.mismatchLabel}</span>
              </div>
            )}

            <div className="space-y-2">
              {pendingBackup.runs.length > 0 && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-er-sm border border-er-border bg-er-surface-alt px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selection.restoreRuns}
                    onChange={() => toggleKey('restoreRuns')}
                    className="mt-0.5 h-4 w-4 accent-er-brand"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-er-primary">
                      <span>Run History</span>
                      <InfoChip tone="brand" tabular>
                        +{preview.runsToAdd} new · {preview.runsToUpdate} updated
                      </InfoChip>
                    </div>
                    <div className="text-er-muted">
                      {preview.runsSkippedDuplicates} duplicate/older skipped
                      {pendingBackup.skippedRunCount > 0
                        ? ` · ${pendingBackup.skippedRunCount} invalid ignored`
                        : ''}
                      . Existing runs are never deleted.
                    </div>
                  </div>
                </label>
              )}

              {(pendingBackup.coachPlans.length > 0 || pendingBackup.weeklySchedule) && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-er-sm border border-er-border bg-er-surface-alt px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selection.restoreScheduleAndPlans}
                    onChange={() => toggleKey('restoreScheduleAndPlans')}
                    className="mt-0.5 h-4 w-4 accent-er-brand"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-er-primary">
                      <span>Schedule &amp; Training Plans</span>
                      <InfoChip tone="neutral" tabular>
                        +{preview.plansToAdd} new · {preview.plansToUpdate} updated
                      </InfoChip>
                    </div>
                    <div className="text-er-muted">
                      Merges approved plans by ID without deleting existing plans.
                    </div>
                  </div>
                </label>
              )}

              {pendingBackup.customWorkouts.length > 0 && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-er-sm border border-er-border bg-er-surface-alt px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selection.restoreCustomWorkouts}
                    onChange={() => toggleKey('restoreCustomWorkouts')}
                    className="mt-0.5 h-4 w-4 accent-er-brand"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-er-primary">
                      <span>Custom Workouts</span>
                      <InfoChip tone="neutral" tabular>
                        +{preview.workoutsToAdd} new · {preview.workoutsToUpdate} updated
                      </InfoChip>
                    </div>
                    <div className="text-er-muted">
                      Merges saved interval and run/walk workouts by ID.
                    </div>
                  </div>
                </label>
              )}

              {pendingBackup.profile && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-er-sm border border-er-border bg-er-surface-alt px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selection.restoreProfile}
                    onChange={() => toggleKey('restoreProfile')}
                    className="mt-0.5 h-4 w-4 accent-er-brand"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold text-er-primary">Runner Profile Measurements</div>
                    <div className="text-er-muted">
                      Replace local age, weight ({pendingBackup.profile.weightKg} kg), and height ({pendingBackup.profile.heightCm} cm).
                    </div>
                  </div>
                </label>
              )}

              {pendingBackup.coachChatHistory.length > 0 && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-er-sm border border-er-border bg-er-surface-alt px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selection.restoreCoachChat}
                    onChange={() => toggleKey('restoreCoachChat')}
                    className="mt-0.5 h-4 w-4 accent-er-brand"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold text-er-primary">
                      AI Coach Chat History ({pendingBackup.coachChatHistory.length} messages)
                    </div>
                    <div className="text-er-muted">
                      Replace current scoped chat thread with the backed-up conversation.
                    </div>
                  </div>
                </label>
              )}

              {pendingBackup.athletePrivacy && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-er-sm border border-er-border bg-er-surface-alt px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={selection.restorePrivacy}
                    onChange={() => toggleKey('restorePrivacy')}
                    className="mt-0.5 h-4 w-4 accent-er-brand"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold text-er-primary">Display Name &amp; Privacy Preferences</div>
                    <div className="text-er-muted">
                      Public visibility and leaderboard opt-in remain off unless already enabled on this device.
                    </div>
                  </div>
                </label>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </Card>
  );
}
