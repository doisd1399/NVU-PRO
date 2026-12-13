import type { ReactNode } from "react";
import "../../styles/HorizontalA3.css";

export function HorizontalActions({children}: {children: ReactNode}) {
  return <section className="a3-actions" aria-label="Ações rápidas">
    <h2>Ações rápidas</h2>
    <div className="a3-actions-row" data-nvu-swipe-ignore>{children}</div>
  </section>;
}
