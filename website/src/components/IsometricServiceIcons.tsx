import React from "react";

interface DioramaProps {
  className?: string;
}

/**
 * Pronto-style 3D Isometric Miniature Diorama Icons + Zomato Gold 3D Emblem
 * Crisp retina-sharp SVGs with multi-layer depth, translucent shadows & CSS hover animation hooks.
 */
export function DioramaWashFold({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      {/* Isometric Plinth Base */}
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#1E5EFF" fillOpacity="0.09" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="url(#plinthLight)" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Mini Front-Load Washer */}
      <rect x="24" y="26" width="44" height="58" rx="9" fill="url(#washerBody)" stroke="#CBD5E1" strokeWidth="1.5" />
      <rect x="29" y="31" width="34" height="8" rx="3" fill="#EFF6FF" />
      <circle cx="34" cy="35" r="2" fill="#05AC5F" />
      <circle cx="40" cy="35" r="2" fill="#1E5EFF" />
      <rect x="49" y="33.5" width="10" height="3" rx="1.5" fill="#93C5FD" />
      {/* Spinning Glass Drum */}
      <circle cx="46" cy="60" r="15" fill="#0F172A" stroke="#E2E8F0" strokeWidth="3.5" />
      <circle cx="46" cy="60" r="11" fill="url(#drumWater)" />
      <path d="M36 60C40 54 52 66 56 60" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M40 53L48 67" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
      {/* Folded Cotton Stack */}
      <rect x="64" y="69" width="34" height="15" rx="5" fill="#1E5EFF" />
      <rect x="64" y="55" width="34" height="15" rx="5" fill="#60A5FA" />
      <rect x="65" y="42" width="32" height="14" rx="5" fill="#FFFFFF" stroke="#DBEAFE" strokeWidth="1.5" />
      <path d="M72 49H90" stroke="#93C5FD" strokeWidth="2" strokeLinecap="round" />
      <circle cx="96" cy="32" r="4" fill="#05AC5F" fillOpacity="0.25" />
      <circle cx="96" cy="32" r="2" fill="#05AC5F" />
      <defs>
        <linearGradient id="plinthLight" x1="16" y1="78" x2="104" y2="100" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#F1F5F9" />
        </linearGradient>
        <linearGradient id="washerBody" x1="24" y1="26" x2="68" y2="84" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#E2E8F0" />
        </linearGradient>
        <linearGradient id="drumWater" x1="35" y1="49" x2="57" y2="71" gradientUnits="userSpaceOnUse">
          <stop stopColor="#3B82F6" />
          <stop offset="1" stopColor="#05AC5F" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function DioramaWashIron({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#05AC5F" fillOpacity="0.09" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="#FFFFFF" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Pressed Collared Shirts Trio */}
      <rect x="26" y="34" width="38" height="48" rx="7" fill="#EFF6FF" stroke="#BFDBFE" strokeWidth="1.5" />
      <path d="M37 34L45 43L53 34" fill="#FFFFFF" stroke="#93C5FD" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="33" y="49" width="24" height="3" rx="1.5" fill="#93C5FD" />
      <rect x="33" y="56" width="18" height="3" rx="1.5" fill="#CBD5E1" />
      {/* Mini Steam Plume & Iron */}
      <path d="M68 48C68 38 78 36 88 38C96 39.5 100 47 98 54H62C63 50 65 48 68 48Z" fill="url(#ironBlue)" />
      <rect x="61" y="54" width="38" height="5" rx="2.5" fill="#0F172A" />
      <path d="M72 34C74 28 70 24 73 19" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M84 31C86 25 82 21 85 16" stroke="#05AC5F" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="64" y="64" width="32" height="18" rx="4" fill="#05AC5F" fillOpacity="0.16" stroke="#05AC5F" strokeWidth="1.2" />
      <path d="M70 73L76 78L88 68" stroke="#05AC5F" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <defs>
        <linearGradient id="ironBlue" x1="62" y1="36" x2="99" y2="54" gradientUnits="userSpaceOnUse">
          <stop stopColor="#60A5FA" />
          <stop offset="1" stopColor="#1E5EFF" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function DioramaDryClean({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#1E5EFF" fillOpacity="0.09" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="#FFFFFF" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Oak Hanger Hook */}
      <path d="M60 17C63.5 17 65 20 63.5 22.5C62 25 60 25.5 60 28" stroke="#D97706" strokeWidth="3" strokeLinecap="round" />
      <path d="M35 37L60 27L85 37" stroke="#B45309" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {/* Tailored Midnight Blazer */}
      <path d="M33 38L60 32L87 38L94 74L79 77L76 54V86H44V54L41 77L26 74L33 38Z" fill="url(#blazerGrad)" />
      {/* Crisp White Shirt V & Lapel */}
      <path d="M51 34L60 56L69 34Z" fill="#FFFFFF" />
      <path d="M51 34L57 52L46 47L51 34Z" fill="#1E293B" />
      <path d="M69 34L63 52L74 47L69 34Z" fill="#1E293B" />
      {/* Protective Cover Highlight */}
      <rect x="34" y="30" width="52" height="58" rx="8" fill="#FFFFFF" fillOpacity="0.12" stroke="#93C5FD" strokeWidth="1.2" strokeDasharray="3 3" />
      <circle cx="88" cy="27" r="4.5" fill="#E9C789" />
      <path d="M88 24V30M85 27H91" stroke="#0C0C0C" strokeWidth="1.5" strokeLinecap="round" />
      <defs>
        <linearGradient id="blazerGrad" x1="26" y1="32" x2="94" y2="86" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1E3A8A" />
          <stop offset="1" stopColor="#0F172A" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function DioramaSteamPress({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#0EA5E9" fillOpacity="0.1" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="#FFFFFF" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Crisp Folded Shirt on Press Board */}
      <rect x="24" y="64" width="72" height="16" rx="8" fill="#EFF6FF" stroke="#93C5FD" strokeWidth="1.5" />
      <rect x="34" y="60" width="52" height="8" rx="4" fill="#FFFFFF" stroke="#BFDBFE" strokeWidth="1.2" />
      {/* Sculpted Cordless Steam Iron */}
      <path d="M40 48L46 31H78C83 31 87 35 87 40L85 48H40Z" fill="#1E5EFF" />
      <path d="M51 31V24H74C78 24 81 26.5 81 31" stroke="#0F172A" strokeWidth="5" strokeLinecap="round" />
      <path d="M36 48H89C92 48 93 53 89 54H35C32 54 33 48 36 48Z" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.2" />
      {/* Vertical Pearl Steam Plumes */}
      <path d="M39 58L35 63M52 57V62M67 57V62M81 58L85 63" stroke="#05AC5F" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="92" cy="24" r="3" fill="#38BDF8" />
    </svg>
  );
}

export function DioramaShoeSpa({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#1E5EFF" fillOpacity="0.1" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="#FFFFFF" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Clean White & Cobalt Sneaker */}
      <path d="M24 72C24 67 27 48 37 46C43 45 48 53 56 54C68 55 79 58 88 64C94 67 96 71 95 75H24V72Z" fill="#FFFFFF" stroke="#1E5EFF" strokeWidth="2" strokeLinejoin="round" />
      <path d="M24 75H95V81C95 83 92 85 88 85H28C25 85 24 82 24 75Z" fill="#0F172A" />
      <path d="M38 56L52 66L66 59" stroke="#1E5EFF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M47 50L52 47M54 53L59 50" stroke="#05AC5F" strokeWidth="2.2" strokeLinecap="round" />
      {/* Floating Suds Bubbles & Brush Accent */}
      <circle cx="80" cy="36" r="9" fill="#E0F2FE" stroke="#38BDF8" strokeWidth="1.5" />
      <circle cx="93" cy="45" r="5" fill="#ECFDF5" stroke="#05AC5F" strokeWidth="1.5" />
      <circle cx="67" cy="29" r="4" fill="#EFF6FF" stroke="#60A5FA" strokeWidth="1.5" />
    </svg>
  );
}

export function DioramaBlankets({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#F59E0B" fillOpacity="0.1" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="#FFFFFF" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Plush Rolled Duvet & Quilt Stack */}
      <rect x="24" y="61" width="72" height="21" rx="10" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="1.5" />
      <rect x="28" y="42" width="64" height="21" rx="10" fill="#FFFBEB" stroke="#FCD34D" strokeWidth="1.5" />
      <circle cx="83" cy="52.5" r="9" fill="#FDE68A" stroke="#F59E0B" strokeWidth="1.5" />
      <circle cx="83" cy="52.5" r="4" fill="#F59E0B" fillOpacity="0.35" />
      {/* Royal Blue Satin Ribbon */}
      <rect x="46" y="40" width="12" height="44" rx="3" fill="#1E5EFF" />
      <path d="M52 40C45 31 37 33 41 39C45 43 52 40 52 40ZM52 40C59 31 67 33 63 39C59 43 52 40 52 40Z" fill="#3B82F6" />
    </svg>
  );
}

export function DioramaCurtains({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#8B5CF6" fillOpacity="0.1" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="#FFFFFF" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Curtain Rod */}
      <rect x="24" y="25" width="72" height="5" rx="2.5" fill="#1E293B" />
      <circle cx="24" cy="27.5" r="4" fill="#64748B" />
      <circle cx="96" cy="27.5" r="4" fill="#64748B" />
      {/* Pleated Drapes */}
      <path d="M30 30H48V82H30V30Z" fill="#6366F1" />
      <path d="M40 30H54V82H40V30Z" fill="#818CF8" />
      <path d="M66 30H80V82H66V30Z" fill="#818CF8" />
      <path d="M76 30H90V82H76V30Z" fill="#6366F1" />
      <rect x="52" y="34" width="16" height="42" rx="3" fill="#EFF6FF" />
      <circle cx="60" cy="52" r="5" fill="#FDE047" />
    </svg>
  );
}

export function DioramaExpressPickup({ className = "w-24 h-24" }: DioramaProps) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <ellipse cx="60" cy="99" rx="44" ry="11" fill="#05AC5F" fillOpacity="0.12" />
      <rect x="16" y="78" width="88" height="22" rx="11" fill="#FFFFFF" stroke="#DDE5ED" strokeWidth="1.5" />
      {/* Sealed Garment Bag + Lightning Stopwatch */}
      <rect x="30" y="34" width="44" height="50" rx="8" fill="#1E5EFF" />
      <path d="M44 34V27C44 24 47 22 52 22C57 22 60 24 60 27V34" stroke="#0F172A" strokeWidth="4" strokeLinecap="round" />
      <rect x="40" y="47" width="24" height="16" rx="4" fill="#FFFFFF" />
      <path d="M45 55H59" stroke="#1E5EFF" strokeWidth="2.5" strokeLinecap="round" />
      {/* 15-Min Emerald Bolt Badge */}
      <circle cx="81" cy="55" r="18" fill="#05AC5F" stroke="#FFFFFF" strokeWidth="3" />
      <path d="M83 45L74 56H81L79 65L88 54H81L83 45Z" fill="#FFFFFF" strokeLinejoin="round" />
    </svg>
  );
}

/** Zomato Gold-Style 3D Metallic Coin & Crown Emblem for QuickPress Plus */
export function GoldPlusCrown3D({ className = "w-28 h-28" }: DioramaProps) {
  return (
    <svg viewBox="0 0 140 140" fill="none" className={className} aria-hidden="true">
      <circle cx="70" cy="70" r="60" fill="url(#goldRadialGlow)" fillOpacity="0.22" />
      <circle cx="70" cy="70" r="48" fill="url(#goldCoinBody)" stroke="url(#goldRim)" strokeWidth="4" />
      <circle cx="70" cy="70" r="40" stroke="#4D3309" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="4 3" />
      {/* Crown Silhouette */}
      <path
        d="M42 84L46 53L60 66L70 46L80 66L94 53L98 84H42Z"
        fill="url(#crownFace)"
        stroke="#4D3309"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect x="42" y="88" width="56" height="7" rx="3.5" fill="#4D3309" />
      <circle cx="70" cy="43" r="4" fill="#FFF7DF" />
      <circle cx="45" cy="50" r="3" fill="#FFF7DF" />
      <circle cx="95" cy="50" r="3" fill="#FFF7DF" />
      <defs>
        <radialGradient id="goldRadialGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(70 70) rotate(90) scale(60)">
          <stop stopColor="#E9C789" />
          <stop offset="1" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="goldCoinBody" x1="22" y1="22" x2="118" y2="118" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F5DDA9" />
          <stop offset="0.45" stopColor="#C9973E" />
          <stop offset="1" stopColor="#7C5310" />
        </linearGradient>
        <linearGradient id="goldRim" x1="22" y1="22" x2="118" y2="118" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF4D6" />
          <stop offset="1" stopColor="#8C6115" />
        </linearGradient>
        <linearGradient id="crownFace" x1="70" y1="46" x2="70" y2="84" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFAEC" />
          <stop offset="1" stopColor="#D6A44B" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Crisp Branded QR SVG for Zomato-style Phone Download Banner */
export function QuickPressQrCodeSvg({ className = "w-36 h-36" }: DioramaProps) {
  return (
    <svg viewBox="0 0 140 140" fill="none" className={className} role="img" aria-label="QuickPress App QR Code">
      <rect width="140" height="140" rx="16" fill="#FFFFFF" />
      {/* Corner Finder Eyes (QuickPress Blue + Emerald accent) */}
      <rect x="12" y="12" width="34" height="34" rx="7" stroke="#1E5EFF" strokeWidth="6" />
      <rect x="22" y="22" width="14" height="14" rx="3" fill="#05AC5F" />

      <rect x="94" y="12" width="34" height="34" rx="7" stroke="#1E5EFF" strokeWidth="6" />
      <rect x="104" y="22" width="14" height="14" rx="3" fill="#05AC5F" />

      <rect x="12" y="94" width="34" height="34" rx="7" stroke="#1E5EFF" strokeWidth="6" />
      <rect x="22" y="104" width="14" height="14" rx="3" fill="#05AC5F" />

      {/* Deterministic Data Matrix Grid */}
      <rect x="56" y="14" width="8" height="8" rx="2" fill="#0C0C0C" />
      <rect x="70" y="14" width="14" height="8" rx="2" fill="#0C0C0C" />
      <rect x="56" y="28" width="16" height="8" rx="2" fill="#0C0C0C" />
      <rect x="78" y="30" width="8" height="14" rx="2" fill="#0C0C0C" />
      <rect x="56" y="42" width="8" height="8" rx="2" fill="#0C0C0C" />

      <rect x="14" y="56" width="14" height="8" rx="2" fill="#0C0C0C" />
      <rect x="34" y="56" width="10" height="8" rx="2" fill="#0C0C0C" />
      <rect x="14" y="70" width="8" height="14" rx="2" fill="#0C0C0C" />
      <rect x="28" y="72" width="16" height="8" rx="2" fill="#0C0C0C" />

      {/* Center QP Emblem */}
      <rect x="54" y="54" width="32" height="32" rx="8" fill="#080C16" />
      <text x="70" y="75" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="800" fontFamily="Lexend, sans-serif">
        QP
      </text>

      <rect x="96" y="56" width="14" height="8" rx="2" fill="#0C0C0C" />
      <rect x="116" y="56" width="10" height="16" rx="2" fill="#0C0C0C" />
      <rect x="96" y="72" width="12" height="12" rx="2" fill="#0C0C0C" />

      <rect x="56" y="96" width="16" height="8" rx="2" fill="#0C0C0C" />
      <rect x="80" y="96" width="12" height="8" rx="2" fill="#0C0C0C" />
      <rect x="98" y="96" width="28" height="8" rx="2" fill="#0C0C0C" />
      <rect x="56" y="112" width="8" height="14" rx="2" fill="#0C0C0C" />
      <rect x="72" y="112" width="18" height="8" rx="2" fill="#0C0C0C" />
      <rect x="98" y="112" width="12" height="14" rx="2" fill="#0C0C0C" />
      <rect x="116" y="114" width="10" height="12" rx="2" fill="#1E5EFF" />
    </svg>
  );
}
