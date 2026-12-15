import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Locale = 'en' | 'ta';

export type I18nKey =
  | 'home'
  | 'myWork'
  | 'alerts'
  | 'profile'
  | 'goodMorning'
  | 'goodAfternoon'
  | 'goodEvening'
  | 'quickLaunch'
  | 'yourWork'
  | 'inProgress'
  | 'upNext'
  | 'viewAll'
  | 'urgent'
  | 'operationsPulse'
  | 'operationsPulseReadonly'
  | 'quickActions'
  | 'openTasks'
  | 'approvals'
  | 'unread'
  | 'updateProgress'
  | 'signIn'
  | 'signingIn'
  | 'username'
  | 'password'
  | 'enterUsername'
  | 'enterPassword'
  | 'usePlantCredentials'
  | 'account'
  | 'language'
  | 'english'
  | 'tamil'
  | 'documents'
  | 'messages'
  | 'attendance'
  | 'leave'
  | 'myShift'
  | 'holidays'
  | 'visits'
  | 'signOut'
  | 'pushNotifications'
  | 'pushEnabled'
  | 'pushDisabled';

const en: Record<I18nKey, string> = {
  home: 'Home',
  myWork: 'My Work',
  alerts: 'Alerts',
  profile: 'Profile',
  goodMorning: 'Good morning',
  goodAfternoon: 'Good afternoon',
  goodEvening: 'Good evening',
  quickLaunch: 'Quick launch',
  yourWork: 'Your work',
  inProgress: 'In progress',
  upNext: 'Up next',
  viewAll: 'View all',
  urgent: 'Urgent',
  operationsPulse: 'Operations pulse',
  operationsPulseReadonly: 'Operations pulse (read-only)',
  quickActions: 'Quick actions',
  openTasks: 'Open tasks',
  approvals: 'Approvals',
  unread: 'Unread',
  updateProgress: 'Update progress',
  signIn: 'Sign in',
  signingIn: 'Signing in…',
  username: 'Username',
  password: 'Password',
  enterUsername: 'Enter your username',
  enterPassword: 'Enter your password',
  usePlantCredentials: 'Use your plant credentials to continue.',
  account: 'Account',
  language: 'Language',
  english: 'English',
  tamil: 'தமிழ்',
  documents: 'Documents',
  messages: 'Messages',
  attendance: 'Attendance',
  leave: 'Leave',
  myShift: 'My shift',
  holidays: 'Holidays',
  visits: 'Visits',
  signOut: 'Sign out',
  pushNotifications: 'Push notifications',
  pushEnabled: 'Push notifications are on for this device.',
  pushDisabled: 'Enable push to get instant alerts on this device.',
};

const ta: Record<I18nKey, string> = {
  home: 'முகப்பு',
  myWork: 'என் பணி',
  alerts: 'எச்சரிக்கைகள்',
  profile: 'சுயவிவரம்',
  goodMorning: 'காலை வணக்கம்',
  goodAfternoon: 'மதிய வணக்கம்',
  goodEvening: 'மாலை வணக்கம்',
  quickLaunch: 'விரைவு தொடக்கம்',
  yourWork: 'உங்கள் பணி',
  inProgress: 'நடைபெறுகிறது',
  upNext: 'அடுத்து',
  viewAll: 'அனைத்தையும் பார்',
  urgent: 'அவசரம்',
  operationsPulse: 'செயல்பாட்டு நிலை',
  operationsPulseReadonly: 'செயல்பாட்டு நிலை (வாசிப்பு மட்டும்)',
  quickActions: 'விரைவு நடவடிக்கைகள்',
  openTasks: 'திறந்த பணிகள்',
  approvals: 'ஒப்புதல்கள்',
  unread: 'படிக்காதவை',
  updateProgress: 'முன்னேற்றத்தைப் புதுப்பி',
  signIn: 'உள்நுழை',
  signingIn: 'உள்நுழைகிறது…',
  username: 'பயனர்பெயர்',
  password: 'கடவுச்சொல்',
  enterUsername: 'உங்கள் பயனர்பெயரை உள்ளிடவும்',
  enterPassword: 'உங்கள் கடவுச்சொல்லை உள்ளிடவும்',
  usePlantCredentials: 'தொடர ஆலை நற்சான்றுகளைப் பயன்படுத்தவும்.',
  account: 'கணக்கு',
  language: 'மொழி',
  english: 'English',
  tamil: 'தமிழ்',
  documents: 'ஆவணங்கள்',
  messages: 'செய்திகள்',
  attendance: 'வருகை',
  leave: 'விடுப்பு',
  myShift: 'என் பணிநேரம்',
  holidays: 'விடுமுறைகள்',
  visits: 'சந்திப்புகள்',
  signOut: 'வெளியேறு',
  pushNotifications: 'புஷ் அறிவிப்புகள்',
  pushEnabled: 'இந்த சாதனத்தில் புஷ் அறிவிப்புகள் இயக்கப்பட்டுள்ளன.',
  pushDisabled: 'உடனடி எச்சரிக்கைகளைப் பெற புஷ் அறிவிப்புகளை இயக்கவும்.',
};

const DICTS: Record<Locale, Record<I18nKey, string>> = { en, ta };
const STORAGE_KEY = 'manatec.locale.v1';

const I18nContext = createContext<{
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: I18nKey) => string;
}>({ locale: 'en', setLocale: () => undefined, t: (key) => en[key] });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((value) => {
        if (value === 'ta' || value === 'en') setLocaleState(value);
      })
      .catch(() => undefined);
  }, []);

  const value = useMemo(
    () => ({
      locale,
      setLocale: (next: Locale) => {
        setLocaleState(next);
        AsyncStorage.setItem(STORAGE_KEY, next).catch(() => undefined);
      },
      t: (key: I18nKey) => DICTS[locale][key] ?? DICTS.en[key] ?? key,
    }),
    [locale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
