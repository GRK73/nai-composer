import { useEffect, useRef, type ReactNode } from "react";

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog ref={ref} className="composer-dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }}>
      <header className="row">
        <h2>{title}</h2>
        <button onClick={close} aria-label="닫기">닫기</button>
      </header>
      {children}
    </dialog>
  );
}
