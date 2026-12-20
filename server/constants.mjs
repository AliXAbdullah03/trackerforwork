export const MODULES = [
  { id: 'HR', name: 'HR', scope: 'Employees, attendance, leave, payroll, contracts' },
  { id: 'Finance', name: 'Finance', scope: 'Accounting, expenses, invoices, payments, budgets' },
  { id: 'Procurement', name: 'Procurement', scope: 'Purchase requests, suppliers, purchase orders' },
  { id: 'Inventory', name: 'Inventory', scope: 'Stock, assets, warehouses' },
  { id: 'Operations', name: 'Operations', scope: 'Tasks, workflows, approvals' },
  { id: 'Documents', name: 'Documents', scope: 'Contracts, employee files, invoices' },
  { id: 'IT & Admin', name: 'IT & Admin', scope: 'Users, roles, permissions, audit logs' },
  { id: 'AI', name: 'AI', scope: 'Document intelligence, reporting, assistants' },
  { id: 'Management', name: 'Management', scope: 'Dashboards, analytics, company overview' }
];

export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
export const TASK_STATUSES = ['Not Started', 'In Progress', 'Blocked', 'Under Review', 'On Hold', 'Completed'];
export const YES_NO = ['Yes', 'No'];
export const ACTION_TYPES = [
  'Started',
  'Progress Update',
  'Waiting on Others',
  'Needs Review',
  'Escalated',
  'Rescheduled',
  'Testing',
  'Deployed',
  'Completed',
  'Follow-up Required'
];
export const UPDATE_STATUSES = [
  'Draft',
  'Shared',
  'Needs Acknowledgement',
  'Acknowledged',
  'Implemented',
  'Closed'
];
export const UPDATE_TYPES = [
  'Code Change',
  'Configuration Change',
  'Database Change',
  'Bug Fix',
  'New Feature',
  'Deployment',
  'Rollback',
  'Integration',
  'Documentation',
  'Other'
];
export const UPDATE_OWNERS = ['Ali Abdullah', 'Issam', 'Both'];

export const USERS = [
  {
    id: 'ali',
    username: 'ali',
    name: 'Ali Abdullah',
    shortName: 'Ali',
    initials: 'AA',
    prefix: 'A',
    defaultPassword: 'ali-work'
  },
  {
    id: 'issam',
    username: 'issam',
    name: 'Issam',
    shortName: 'Issam',
    initials: 'IS',
    prefix: 'I',
    defaultPassword: 'issam-work'
  }
];

export const SHEET_URL =
  'https://docs.google.com/spreadsheets/d/16XwQrUeOjQTQvrnqpZpetvTSJ2t1-BPfnCD-F7svdvE/edit';
