import {
  AudioLines,
  Clock,
  Mic,
  Moon,
  Plus,
  Settings,
  Sun,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import type { TranscriptionDto } from '@/lib/api';
import { cn } from '@/lib/utils';

export type NavTab = 'studio' | 'history' | 'settings';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onNewSession: () => void;
  recentTranscripts: TranscriptionDto[];
  selectedTranscriptId: string | null;
  onOpenTranscript: (record: TranscriptionDto) => void;
  connected: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  onNewSession,
  recentTranscripts,
  selectedTranscriptId,
  onOpenTranscript,
  connected,
  theme,
  onToggleTheme,
}: SidebarProps) {
  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:w-68 lg:border-r lg:border-b-0">
      <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-4 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <AudioLines className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
              VaaniFlow
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Multilingual transcription
            </div>
          </div>
        </div>

        <Badge tone={connected ? 'emerald' : 'amber'}>
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              connected ? 'bg-emerald-500' : 'bg-amber-500'
            )}
          />
          {connected ? 'Connected' : 'Offline'}
        </Badge>
      </div>

      <div className="p-3">
        <Button
          variant="primary"
          className="w-full justify-center"
          onClick={onNewSession}
          data-testid="new-session-btn"
        >
          <Plus className="h-4 w-4" />
          New session
        </Button>
      </div>

      <nav className="space-y-1 px-3" aria-label="Primary navigation">
        <NavButton
          active={activeTab === 'studio'}
          icon={<Mic className="h-4 w-4" />}
          label="Live studio"
          onClick={() => onSelectTab('studio')}
          testId="nav-studio"
        />
        <NavButton
          active={activeTab === 'history'}
          icon={<Clock className="h-4 w-4" />}
          label="History"
          onClick={() => onSelectTab('history')}
          testId="nav-history"
        />
        <NavButton
          active={activeTab === 'settings'}
          icon={<Settings className="h-4 w-4" />}
          label="Settings"
          onClick={() => onSelectTab('settings')}
          testId="nav-settings"
        />
      </nav>

      <div className="mt-5 hidden flex-1 flex-col overflow-hidden px-3 lg:flex">
        <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Recent
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto pr-1">
          {recentTranscripts.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-400 dark:text-slate-500">
              No transcripts yet. Record a live session to see it here.
            </p>
          ) : (
            recentTranscripts.slice(0, 8).map((item) => {
              const active = item.id === selectedTranscriptId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenTranscript(item)}
                  className={cn(
                    'w-full truncate rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                    active
                      ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  )}
                >
                  {item.title}
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-slate-200/80 px-4 py-3 dark:border-slate-800">
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {theme === 'dark' ? 'Dark theme' : 'Light theme'}
        </span>
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleTheme}
          aria-label="Toggle color theme"
          data-testid="theme-toggle-btn"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>
    </aside>
  );
}

function NavButton({
  active,
  icon,
  label,
  onClick,
  testId,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors cursor-pointer',
        active
          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
