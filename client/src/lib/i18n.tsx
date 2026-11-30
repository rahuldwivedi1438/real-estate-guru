// English / Hindi toggle (PRD §9 usability). Covers navigation and common labels; content stays as entered.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const HI: Record<string, string> = {
  Dashboard: 'डैशबोर्ड', Projects: 'प्रोजेक्ट', Leads: 'लीड', Clients: 'ग्राहक', Employees: 'कर्मचारी', Attendance: 'उपस्थिति', Leave: 'छुट्टी',
  Expenses: 'खर्च', Requests: 'अनुरोध', 'Support tickets': 'सहायता टिकट', Settings: 'सेटिंग्स', 'Log out': 'लॉग आउट', Notifications: 'सूचनाएं',
  Profile: 'प्रोफ़ाइल', 'My profile': 'मेरी प्रोफ़ाइल', Subscription: 'सदस्यता', 'Search leads, clients, projects…': 'लीड, ग्राहक, प्रोजेक्ट खोजें…', Home: 'होम', More: 'और',
  'Add lead': 'लीड जोड़ें', Export: 'निर्यात', Import: 'आयात', Save: 'सहेजें', Cancel: 'रद्द करें', Call: 'कॉल', Share: 'शेयर', 'Update status': 'स्थिति बदलें',
  'Mark attendance': 'उपस्थिति दर्ज करें', 'Check in': 'चेक इन', 'Check out': 'चेक आउट', 'Apply for leave': 'छुट्टी के लिए आवेदन', 'Add expense': 'खर्च जोड़ें',
  'Follow-ups due': 'बकाया फ़ॉलो-अप', 'Next follow-ups': 'अगले फ़ॉलो-अप', 'See all': 'सभी देखें', 'Total leads': 'कुल लीड', 'Site visits today': 'आज की साइट विज़िट',
};
type Lang = 'en' | 'hi';
const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (s: string) => string }>({ lang: 'en', setLang: () => {}, t: (s) => s });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => { try { return (localStorage.getItem('reg_lang') as Lang) || 'en'; } catch { return 'en'; } });
  useEffect(() => { try { localStorage.setItem('reg_lang', lang); } catch { /* ignore */ } document.documentElement.lang = lang; }, [lang]);
  const t = (s: string) => (lang === 'hi' ? HI[s] || s : s);
  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}
export const useI18n = () => useContext(Ctx);
