export type DashboardEmployeeSnapshot = {
  id: number;
  name: string;
  companyId: number;
  companyName: string;
  status: string;
  siteName: string | null;
  expectedEndTime: string | null;
  updatedTime: string | null;
  overdue: boolean;
};

export function getChangedEmployeeIds(
  previous: DashboardEmployeeSnapshot[],
  current: DashboardEmployeeSnapshot[],
) {
  if (previous.length === 0) return [];
  const previousById = new Map(previous.map((employee) => [employee.id, employee]));

  return current.flatMap((employee) => {
    const before = previousById.get(employee.id);
    if (!before) return [employee.id];
    const changed = before.name !== employee.name
      || before.companyId !== employee.companyId
      || before.companyName !== employee.companyName
      || before.status !== employee.status
      || before.siteName !== employee.siteName
      || before.expectedEndTime !== employee.expectedEndTime
      || before.updatedTime !== employee.updatedTime
      || before.overdue !== employee.overdue;
    return changed ? [employee.id] : [];
  });
}
