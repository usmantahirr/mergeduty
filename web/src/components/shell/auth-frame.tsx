import type { ReactNode } from "react";

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="dawn-auth">
      <section>
        <div className="dawn-welcome">
          <div className="dawn-logo"><span />MergeDuty</div>
          <div>
            <p>Every review has an owner.</p>
            <span>See who’s on duty, what needs a decision and who takes over next.</span>
          </div>
          <div className="dawn-scenery" aria-hidden />
        </div>
        <div className="dawn-entry">{children}</div>
      </section>
    </main>
  );
}
