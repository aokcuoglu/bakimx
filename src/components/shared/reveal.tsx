"use client";

import {
  useEffect,
  useRef,
  type CSSProperties,
  type ComponentPropsWithoutRef,
  type ElementType,
  type HTMLAttributes,
  type ReactNode,
  type RefAttributes,
} from "react";

/**
 * Görünüm alanına girince bir kez oynayan beliriş animasyonu — landing
 * section'larındaki `framer-motion` `whileInView` kullanımının yerini alır
 * (BAK-165).
 *
 * Neden kendi bileşenimiz: `whileInView` tek başına framer-motion'ın tamamını
 * (132 kB ham / 37.8 kB br) landing'in ilk yüküne sokuyordu ve `initial`
 * değerini sunucu HTML'ine satır içi `opacity:0` olarak basarak içeriği
 * hidrasyona kadar görünmez bırakıyordu. Buradaki iş bir IntersectionObserver'a
 * iniyor; animasyonun kendisi `globals.css`te (`reveal-in`).
 *
 * `data-reveal` SUNUCUDA `pending` basılır. Bunu istemcide sonradan eklemek
 * daha "ilerici" görünürdü ama SSR çıktısı zaten boyanmış olurdu, yani öge
 * önce görünüp sonra gizlenir ve her kartta bir titreme kalırdı. Gizliliği
 * geri alan iki kaçış yolu da JS gerektirmez: hareket azaltma tercihi (media
 * query hiç eşleşmez) ve JS kapalıyken `layout.tsx`teki `<noscript>` kuralı.
 */
type RevealDirection = "up" | "left" | "right" | "fade";

const DIRECTION_VARS: Record<RevealDirection, CSSProperties> = {
  up: {},
  left: { "--reveal-x": "-1rem", "--reveal-y": "0" } as CSSProperties,
  right: { "--reveal-x": "1rem", "--reveal-y": "0" } as CSSProperties,
  fade: { "--reveal-x": "0", "--reveal-y": "0" } as CSSProperties,
};

type RevealProps<T extends ElementType> = {
  as?: T;
  /** Başlangıç yönü; `fade` yalnız opaklık değiştirir. */
  from?: RevealDirection;
  /** Kademeli giriş gecikmesi (ms). */
  delay?: number;
  /**
   * Gizliliği sunucuda DEĞİL hidrasyondan sonra, yalnız ilk ekranın altındaki
   * ögeye uygular: SSR çıktısı hiçbir şeyi gizlemez, ilk ekran/LCP etkilenmez.
   */
  deferred?: boolean;
  /** Animasyonun tetiklenmesi için görünmesi gereken oran (0–1). */
  amount?: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
} & Omit<
  ComponentPropsWithoutRef<T>,
  "as" | "from" | "delay" | "deferred" | "amount" | "className" | "style" | "children"
>;

export function Reveal<T extends ElementType = "div">({
  as,
  from = "up",
  delay = 0,
  deferred = false,
  amount = 0.2,
  className,
  style,
  children,
  ...rest
}: RevealProps<T>) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Gözlemci yoksa animasyonu atla ve içeriği kalıcı olarak göster:
    // `pending` bırakılırsa içerik hiç görünmez.
    if (typeof IntersectionObserver === "undefined") {
      el.dataset.reveal = "shown";
      return;
    }

    if (deferred) {
      // Hidrasyonda zaten görünür olan (ilk ekran) öge hiç gizlenmez.
      if (el.getBoundingClientRect().top < window.innerHeight) return;
      el.dataset.reveal = "pending";
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        el.dataset.reveal = "shown";
        observer.disconnect();
      },
      { threshold: amount },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [amount, deferred]);

  // `createElement` yerine JSX: ref'i props nesnesinin içinde geçirmek React
  // Compiler'ın `react-hooks/refs` kuralını tetikliyor (render sırasında ref
  // okunuyor sayılıyor).
  // Props are narrowed to HTML attributes: @react-three/fiber widens the global JSX element
  // list with three.js elements, and a bare `ElementType` then collapses its props to `never`.
  const Component = (as ?? "div") as ElementType<HTMLAttributes<HTMLElement> & RefAttributes<HTMLElement>>;

  return (
    <Component
      {...rest}
      ref={ref}
      className={className}
      data-reveal={deferred ? undefined : "pending"}
      style={{
        ...DIRECTION_VARS[from],
        ...(delay ? ({ "--reveal-delay": `${delay}ms` } as CSSProperties) : null),
        ...style,
      }}
    >
      {children}
    </Component>
  );
}
