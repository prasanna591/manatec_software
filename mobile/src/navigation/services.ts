import Ionicons from '@expo/vector-icons/Ionicons';

import AttendanceScreen from '../screens/AttendanceScreen';
import CatalogScreen from '../screens/CatalogScreen';
import DirectoryScreen from '../screens/DirectoryScreen';
import ExpensesScreen from '../screens/ExpensesScreen';
import GuestScreen from '../screens/GuestScreen';
import HelpdeskScreen from '../screens/HelpdeskScreen';
import HolidaysScreen from '../screens/HolidaysScreen';
import LeaveScreen from '../screens/LeaveScreen';
import MachineShopScreen from '../screens/MachineShopScreen';
import MaterialRequestsScreen from '../screens/MaterialRequestsScreen';
import NoticesScreen from '../screens/NoticesScreen';
import OvertimeScreen from '../screens/OvertimeScreen';
import ProcurementScreen from '../screens/ProcurementScreen';
import ProductionScreen from '../screens/ProductionScreen';
import QualityScreen from '../screens/QualityScreen';
import QuotesScreen from '../screens/QuotesScreen';
import ShiftsScreen from '../screens/ShiftsScreen';
import StockScreen from '../screens/StockScreen';
import TrainingFeedbackScreen from '../screens/TrainingFeedbackScreen';
import VisitsScreen from '../screens/VisitsScreen';

export type IoniconName = keyof typeof Ionicons.glyphMap;

/**
 * Every module reachable from the Work area. Each entry carries the permission
 * the backend enforces, so the list only offers what the role can actually do.
 */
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
  Catalog: { component: CatalogScreen, title: 'Catalogue' },
  Stock: { component: StockScreen, title: 'Inventory' },
  Procurement: { component: ProcurementScreen, title: 'Procurement' },
  Production: { component: ProductionScreen, title: 'Production' },
  Quality: { component: QualityScreen, title: 'Quality' },
  Machines: { component: MachineShopScreen, title: 'Machine shop' },
  MaterialReq: { component: MaterialRequestsScreen, title: 'Material requests' },
  Quotes: { component: QuotesScreen, title: 'Quotations' },
  TrainingFeedback: { component: TrainingFeedbackScreen, title: 'Training Feedback' },
} as const;

export type ServiceRoute = keyof typeof SERVICE_ROUTES;

export type ServiceGroup = 'People' | 'Company' | 'Operations' | 'Quality';

export const SERVICE_GROUPS: { key: ServiceGroup; label: string }[] = [
  { key: 'People', label: 'People & support' },
  { key: 'Company', label: 'Company' },
  { key: 'Operations', label: 'Operations' },
  { key: 'Quality', label: 'Quality' },
];

export interface ServiceMeta {
  name: ServiceRoute;
  icon: IoniconName;
  perm?: string;
  group: ServiceGroup;
}

/** Sidebar / drawer order for the module list. */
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
  { name: 'Catalog', icon: 'pricetags-outline', perm: 'Catalog', group: 'Operations' },
  { name: 'Stock', icon: 'cube-outline', perm: 'Inventory', group: 'Operations' },
  { name: 'Procurement', icon: 'cart-outline', perm: 'Purchase', group: 'Operations' },
  { name: 'Production', icon: 'construct-outline', perm: 'Production', group: 'Operations' },
  { name: 'Machines', icon: 'hardware-chip-outline', perm: 'Machines', group: 'Operations' },
  { name: 'MaterialReq', icon: 'file-tray-stacked-outline', perm: 'MaterialReq', group: 'Operations' },
  { name: 'Quotes', icon: 'document-text-outline', perm: 'Quotations', group: 'Operations' },
  { name: 'Quality', icon: 'shield-checkmark-outline', perm: 'Quality', group: 'Quality' },
];
