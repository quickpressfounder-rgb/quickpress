export type LanguageCode = "en" | "hi" | "mr" | "bn" | "ta" | "te" | "kn" | "ml" | "gu" | "pa";

export interface LanguageOption {
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  subtext: string;
  scriptBadge: string;
}

export type TranslationParams = Record<string, string | number>;

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  {
    code: "hi",
    nativeName: "हिन्दी",
    englishName: "Hindi",
    subtext: "हिन्दी में जारी रखें",
    scriptBadge: "आ",
  },
  {
    code: "en",
    nativeName: "English",
    englishName: "English",
    subtext: "Continue in English",
    scriptBadge: "A",
  },
  {
    code: "mr",
    nativeName: "मराठी",
    englishName: "Marathi",
    subtext: "मराठी मध्ये सुरू ठेवा",
    scriptBadge: "म",
  },
  {
    code: "ml",
    nativeName: "മലയാളം",
    englishName: "Malayalam",
    subtext: "മലയാളത്തിൽ തുടരുക",
    scriptBadge: "മ",
  },
  {
    code: "kn",
    nativeName: "ಕನ್ನಡ",
    englishName: "Kannada",
    subtext: "ಕನ್ನಡದಲ್ಲಿ ಮುಂದುವರಿಯಿರಿ",
    scriptBadge: "ಕ",
  },
  {
    code: "te",
    nativeName: "తెలుగు",
    englishName: "Telugu",
    subtext: "తెలుగులో కొనసాగించండి",
    scriptBadge: "తె",
  },
  {
    code: "bn",
    nativeName: "বাংলা",
    englishName: "Bangla",
    subtext: "বাংলায় চালিয়ে যান",
    scriptBadge: "বা",
  },
  {
    code: "ta",
    nativeName: "தமிழ்",
    englishName: "Tamil",
    subtext: "தமிழில் தொடரவும்",
    scriptBadge: "த",
  },
  {
    code: "gu",
    nativeName: "ગુજરાતી",
    englishName: "Gujarati",
    subtext: "ગુજરાતીમાં આગળ વધો",
    scriptBadge: "ગ",
  },
  {
    code: "pa",
    nativeName: "ਪੰਜਾਬੀ",
    englishName: "Punjabi",
    subtext: "ਪੰਜਾਬੀ ਵਿੱਚ ਜਾਰੀ ਰੱਖੋ",
    scriptBadge: "ਪ",
  },
];

