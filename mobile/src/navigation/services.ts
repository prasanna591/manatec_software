import Ionicons from '@expo/vector-icons/Ionicons';

import AttendanceScreen from '../screens/AttendanceScreen';
import ChatScreen from '../screens/ChatScreen';
import DirectoryScreen from '../screens/DirectoryScreen';
import DocumentsScreen from '../screens/DocumentsScreen';
import ExpensesScreen from '../screens/ExpensesScreen';
import GuestScreen from '../screens/GuestScreen';
import HelpdeskScreen from '../screens/HelpdeskScreen';
import HolidaysScreen from '../screens/HolidaysScreen';
import LeaveScreen from '../screens/LeaveScreen';
import NoticesScreen from '../screens/NoticesScreen';
import OvertimeScreen from '../screens/OvertimeScreen';
import ShiftsScreen from '../screens/ShiftsScreen';
import TrainingFeedbackScreen from '../screens/TrainingFeedbackScreen';
import VisitsScreen from '../screens/VisitsScreen';

export type IoniconName = keyof typeof Ionicons.glyphMap;

export const SERVICE_ROUTES = {
  Attendance: { component: AttendanceScreen, title: 'Attendance' },
  Leave: { component: LeaveScreen, title: 'Leave' },
  Shifts: { component: ShiftsScreen, title: 'My shift' },
  Holidays: { component: HolidaysScreen, title: 'Holiday calendar' },
  Expenses: { component: ExpensesScreen, title: 'Expense claims' },
  Overtime: { component: OvertimeScreen, title: 'Overtime' },
  Helpdesk: { component: HelpdeskScreen, title: 'Helpdesk' },
  Directory: { component: DirectoryScreen, title: 'Directory' },
  Visits: { component: VisitsScreen, title: 'Visits' },
  Guests: { component: GuestScreen, title: 'Guest visits' },
  Notices: { component: NoticesScreen, title: 'Company notices' },
  TrainingFeedback: { component: TrainingFeedbackScreen, title: 'Training Feedback' },
  Documents: { component: DocumentsScreen, title: 'Documents' },
  Chat: { component: ChatScreen, title: 'Messages' },
} as const;

export type ServiceRoute = keyof typeof SERVICE_ROUTES;
export type ServiceGroup = 'My day' | 'My work' | 'Alerts & support' | 'Self-service';

export const SERVICE_GROUPS: { key: ServiceGroup; label: string }[] = [
  { key: 'My day', label: 'My day' },
  { key: 'My work', label: 'My work' },
  { key: 'Alerts & support', label: 'Alerts & support' },
  { key: 'Self-service', label: 'Self-service' },
];

/** Services are owned by a tab stack on mobile; the web shell lists the same set flat. */
export const HOME_SERVICES: ServiceRoute[] = ['Attendance', 'Leave', 'Shifts', 'Holidays', 'Visits'];
export const TASK_SERVICES: ServiceRoute[] = ['TrainingFeedback'];
export const ALERT_SERVICES: ServiceRoute[] = ['Notices', 'Helpdesk', 'Chat'];
export const PROFILE_SERVICES: ServiceRoute[] = ['Expenses', 'Overtime', 'Directory', 'Guests', 'Documents'];

export interface ServiceMeta {
  name: ServiceRoute;
  icon: IoniconName;
  perm?: string;
  group: ServiceGroup;
}

export const SERVICES: ServiceMeta[] = [
  { name: 'Attendance', icon: 'finger-print-outline', group: 'My day' },
  { name: 'Leave', icon: 'calendar-outline', group: 'My day' },
  { name: 'Shifts', icon: 'time-outline', group: 'My day' },
  { name: 'Holidays', icon: 'sparkles-outline', group: 'My day' },
  { name: 'Visits', icon: 'walk-outline', perm: 'Visits', group: 'My day' },
  { name: 'TrainingFeedback', icon: 'chatbubble-outline', perm: 'Training', group: 'My work' },
  { name: 'Notices', icon: 'megaphone-outline', perm: 'Notifications', group: 'Alerts & support' },
  { name: 'Helpdesk', icon: 'headset-outline', perm: 'Helpdesk', group: 'Alerts & support' },
  { name: 'Expenses', icon: 'receipt-outline', perm: 'Expenses', group: 'Self-service' },
  { name: 'Overtime', icon: 'time-outline', perm: 'Overtime', group: 'Self-service' },
  { name: 'Directory', icon: 'people-outline', perm: 'Directory', group: 'Self-service' },
  { name: 'Guests', icon: 'people-outline', perm: 'Guests', group: 'Self-service' },
  { name: 'Documents', icon: 'folder-outline', group: 'Self-service' },
  { name: 'Chat', icon: 'chatbubbles-outline', group: 'Alerts & support' },
];
