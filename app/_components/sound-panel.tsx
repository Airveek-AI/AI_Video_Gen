"use client";

import type { ChatEditor } from "./use-chat-editor";

type Props = {
  editor: ChatEditor;
  // Opens Edit settings (the sidebar, or the sheet on a phone), the only place music is switched on or off.
  onOpenSettings: () => void;
};

// The Sound tab. Choosing a mood and level is Phase 1b; for now it shows what plays and sends the creator to the chat.
export function SoundPanel({ editor, onOpenSettings }: Props) {
  const { timeline } = editor;
  if (!timeline) return null;
  const off = timeline.settings?.music === false;
  const sound = timeline.sound;
  return (
    <div id="sound-panel" className="flex flex-col gap-3 text-[15px] leading-6">
      {off ? (
        <p>
          Music is off in Edit settings.{" "}
          <button id="sound-settings-link" type="button" onClick={onOpenSettings} className="inline-flex min-h-11 items-center underline md:min-h-0">Open Edit settings</button>
        </p>
      ) : (
        <>
          <p>{sound ? `Music: ${sound.auto ? "chosen for you" : sound.music}${sound.auto && sound.music ? ` · ${sound.music}` : ""}` : "No music in this version."}</p>
          <p className="text-[13px] text-muted">To change the music, ask in the chat below, for example “make the music calmer”.</p>
        </>
      )}
    </div>
  );
}
