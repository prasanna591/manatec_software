import Ionicons from '@expo/vector-icons/Ionicons';

import AttendanceScreen from '../screens/AttendanceScreen';
import DirectoryScreen from '../screens/DirectoryScreen';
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
} as const;

export type ServiceRoute = keyof typeof SERVICE_ROUTES;
export type ServiceGroup = 'People' | 'Company';

export const SERVICE_GROUPS: { key: ServiceGroup; label: string }[] = [
  { key: 'People', label: 'People & support' },
  { key: 'Company', label: 'Company' },
];

export interface ServiceMeta {
  name: ServiceRoute;
  icon: IoniconName;
  perm?: string;
  group: ServiceGroup;
}

export const SERVICES: ServiceMeta[] = [
  { name: 'Attendance', icon: 'finger-print-outline', group: 'People' },
  { name: 'Leave', icon: 'calendar-outline', group: 'People' },
  { name: 'Shifts', icon: 'time-outline', group: 'People' },
  { name: 'Holidays', icon: 'sparkles-outline', group: 'People' },
  { name: 'Expenses', icon: 'receipt-outline', perm: 'Expenses', group: 'People' },
  { name: 'Overtime', icon: 'time-outline', perm: 'Overtime', group: 'People' },
  { name: 'Helpdesk', icon: 'headset-outline', perm: 'Helpdesk', group: 'People' },
  { name: 'Directory', icon: 'people-outline', perm: 'Directory', group: 'People' },
  { name: 'TrainingFeedback', icon: 'chatbubble-outline', perm: 'Training', group: 'People' },
  { name: 'Notices', icon: 'megaphone-outline', perm: 'Notifications', group: 'Company' },
  { name: 'Visits', icon: 'walk-outline', perm: 'Visits', group: 'Company' },
  { name: 'Guests', icon: 'people-outline', perm: 'Guests', group: 'Company' },
];
