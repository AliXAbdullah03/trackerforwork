export const MODULES = [
  { id: 'Tayseer Header', name: 'Tayseer Header', scope: 'Tayseer site header and navigation', group: 'Tayseer' },
  { id: 'Tayseer Master landing page', name: 'Tayseer Master landing page', scope: 'Tayseer master landing page', group: 'Tayseer' },
  { id: 'Tayseer HR', name: 'Tayseer HR', scope: 'Employees, attendance, leave, payroll, contracts', group: 'Tayseer' },
  { id: 'Tayseer Finance', name: 'Tayseer Finance', scope: 'Accounting, expenses, invoices, payments, budgets', group: 'Tayseer' },
  { id: 'Tayseer Procurement', name: 'Tayseer Procurement', scope: 'Purchase requests, suppliers, purchase orders', group: 'Tayseer' },
  { id: 'Tayseer Inventory', name: 'Tayseer Inventory', scope: 'Stock, assets, warehouses', group: 'Tayseer' },
  { id: 'Tayseer Operations', name: 'Tayseer Operations', scope: 'Tasks, workflows, approvals', group: 'Tayseer' },
  { id: 'Tayseer Documents', name: 'Tayseer Documents', scope: 'Contracts, employee files, invoices', group: 'Tayseer' },
  { id: 'Tayseer IT & Admin', name: 'Tayseer IT & Admin', scope: 'Users, roles, permissions, audit logs', group: 'Tayseer' },
  { id: 'Tayseer AI', name: 'Tayseer AI', scope: 'Document intelligence, reporting, assistants', group: 'Tayseer' },
  { id: 'Tayseer Management', name: 'Tayseer Management', scope: 'Dashboards, analytics, company overview', group: 'Tayseer' }
];

const LEGACY_MODULES = {
  HR: 'Tayseer HR',
  Finance: 'Tayseer Finance',
  Procurement: 'Tayseer Procurement',
  Inventory: 'Tayseer Inventory',
  Operations: 'Tayseer Operations',
  Documents: 'Tayseer Documents',
  'IT & Admin': 'Tayseer IT & Admin',
  AI: 'Tayseer AI',
  Management: 'Tayseer Management'
};

export function canonicalModule(value) {
  const name = String(value || '').trim();
  return LEGACY_MODULES[name] || name;
}

export function isKnownModule(value, modules = MODULES) {
  return modules.some((mod) => mod.id === canonicalModule(value));
}

export const PROJECT_STATUSES = ['Planning', 'Active', 'On Hold', 'Completed'];

export function moduleIdFor(projectName, moduleName) {
  const project = String(projectName || '').trim();
  const name = String(moduleName || '').trim();
  if (!name) return '';
  if (name.toLowerCase() === project.toLowerCase() || name.toLowerCase().startsWith(`${project.toLowerCase()} `)) {
    return name;
  }
  return `${project} ${name}`;
}

export function flattenModules(projects) {
  return (projects || []).flatMap((project) =>
    (project.modules || []).map((mod) => ({
      id: mod.id,
      name: mod.name || mod.id,
      scope: mod.scope || '',
      group: project.name,
      projectId: project.id
    }))
  );
}

export function seedProjects() {
  const stamp = new Date().toISOString();
  return [
    {
      id: 'tayseer',
      name: 'Tayseer',
      client: 'Tayseer',
      description: 'Tayseer website and operating modules currently in delivery.',
      status: 'Active',
      startDate: stamp.slice(0, 10),
      dueDate: '',
      owner: 'Both',
      modules: MODULES.map(({ group, ...mod }) => mod),
      createdAt: stamp,
      updatedAt: stamp
    }
  ];
}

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
