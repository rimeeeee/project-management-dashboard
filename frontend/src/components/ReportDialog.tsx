/* 뒤를 어둡게 깔고 가운데에 띄우는 큰 입력 창 (보고 입력에서 씁니다).

   알림 팝업(Modal)과 따로 둔 까닭은 크기와 닫는 방식이 달라서입니다.
     · 바깥(어두운 곳)을 눌러도 닫지 않습니다. 적던 보고가 실수 한 번에
       사라지면 안 되기 때문입니다. [닫기] 나 Esc 로만 닫습니다.
     · 닫기 요청은 onRequestClose 로 넘깁니다. 적다 만 것이 있는지는
       부르는 쪽이 알고 있으므로, 물어볼지도 그쪽이 정합니다.
     · 열려 있는 동안 뒤 화면은 스크롤되지 않고, Tab 은 창 안에서만 돕니다.
       닫으면 창을 열었던 단추로 초점을 돌려 놓습니다.
   확인 팝업(Modal, #scrim)이 이 창 위에 뜨면 Esc 는 그쪽이 받습니다. */
import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  labelledBy: string;
  onRequestClose: () => void;
  children: ReactNode;
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),' +
  'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export default function ReportDialog({ labelledBy, onRequestClose, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // 닫기 함수는 입력할 때마다 새로 만들어지므로 최신 것을 잡아 둡니다
  const closeRef = useRef(onRequestClose);
  closeRef.current = onRequestClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const body = document.body;
    const prevOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    // 첫 입력칸이 아니라 창에 초점을 둡니다. 화면 낭독기가 제목부터 읽습니다.
    box.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (document.getElementById("scrim")) return;   // 위에 확인 팝업이 떠 있음
      if (e.isComposing) return;                       // 한글을 조합하는 중
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const now = document.activeElement;
      if (e.shiftKey && (now === first || now === box.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && now === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      body.style.overflow = prevOverflow;
      before?.focus?.();
    };
  }, []);

  return (
    <div className="rp-scrim">
      <div className="rp-box" role="dialog" aria-modal="true" aria-labelledby={labelledBy}
           tabIndex={-1} ref={box}>
        {children}
      </div>
    </div>
  );
}
