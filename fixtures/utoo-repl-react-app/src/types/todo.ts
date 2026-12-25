export type Priority = 'low' | 'medium' | 'high';
export type Status = 'todo' | 'in_progress' | 'done';

export interface Task {
  id: string;
  title: string;
  description?: string;
  status: Status;
  priority: Priority;
  tags: string[];
  dueDate?: string;
  createdAt: string;
}

export interface FilterConfig {
  search: string;
  priority?: Priority;
  tags: string[];
}

export const COLUMN_CONFIG: Record<Status, { label: string; className: string }> = {
  todo: { label: 'To Do', className: 'bg-gray-400' },
  in_progress: { label: 'In Progress', className: 'bg-blue-500' },
  done: { label: 'Done', className: 'bg-green-500' },
};

export const PRIORITY_CONFIG: Record<Priority, { label: string; className: string }> = {
  high: { label: 'High', className: 'bg-red-100 text-red-700 border-red-200' },
  medium: { label: 'Medium', className: 'bg-orange-100 text-orange-700 border-orange-200' },
  low: { label: 'Low', className: 'bg-gray-100 text-gray-600 border-gray-200' },
};
