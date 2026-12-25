import { useCallback, useEffect, useMemo, useReducer } from 'react';

import type { FilterConfig, Status, Task } from '@/types/todo';

const STORAGE_KEY = 'kanban-todo-tasks';

const INITIAL_TASKS: Task[] = [
  {
    id: 'task-seed-1',
    title: 'Verify Tailwind styles',
    description: 'Confirm PostCSS output is applied in the browser preview.',
    status: 'todo',
    priority: 'medium',
    tags: ['ui'],
    dueDate: '2027-01-15',
    createdAt: '2026-12-01T00:00:00.000Z',
  },
];

type TaskAction =
  | { type: 'ADD_TASK'; payload: Omit<Task, 'id' | 'createdAt'> }
  | { type: 'UPDATE_TASK'; payload: { id: string } & Partial<Omit<Task, 'id' | 'createdAt'>> }
  | { type: 'DELETE_TASK'; payload: string }
  | { type: 'MOVE_TASK'; payload: { id: string; status: Status } };

function taskReducer(state: Task[], action: TaskAction): Task[] {
  switch (action.type) {
    case 'ADD_TASK':
      return [
        ...state,
        {
          ...action.payload,
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
        },
      ];
    case 'UPDATE_TASK': {
      const { id, ...changes } = action.payload;
      return state.map((t) => (t.id === id ? { ...t, ...changes } : t));
    }
    case 'DELETE_TASK':
      return state.filter((t) => t.id !== action.payload);
    case 'MOVE_TASK':
      return state.map((t) =>
        t.id === action.payload.id ? { ...t, status: action.payload.status } : t
      );
    default:
      return state;
  }
}

function isValidTask(item: unknown): item is Task {
  if (typeof item !== 'object' || item === null) return false;
  const t = item as Record<string, unknown>;
  return (
    typeof t.id === 'string' &&
    typeof t.title === 'string' &&
    typeof t.status === 'string' &&
    typeof t.priority === 'string' &&
    Array.isArray(t.tags) &&
    typeof t.createdAt === 'string'
  );
}

function loadFromStorage(): Task[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_TASKS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return INITIAL_TASKS;
    const valid = parsed.filter(isValidTask);
    return valid.length > 0 ? valid : INITIAL_TASKS;
  } catch {
    return INITIAL_TASKS;
  }
}

export function useTasks() {
  const [tasks, dispatch] = useReducer(taskReducer, undefined, loadFromStorage);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch {
      // Ignore quota errors so in-memory state keeps working.
    }
  }, [tasks]);

  const addTask = useCallback((data: Omit<Task, 'id' | 'createdAt'>) => {
    dispatch({ type: 'ADD_TASK', payload: data });
  }, []);

  const updateTask = useCallback((id: string, changes: Partial<Omit<Task, 'id' | 'createdAt'>>) => {
    dispatch({ type: 'UPDATE_TASK', payload: { id, ...changes } });
  }, []);

  const deleteTask = useCallback((id: string) => {
    dispatch({ type: 'DELETE_TASK', payload: id });
  }, []);

  const moveTask = useCallback((id: string, status: Status) => {
    dispatch({ type: 'MOVE_TASK', payload: { id, status } });
  }, []);

  const filterTasks = useCallback(
    (config: FilterConfig): Task[] =>
      tasks.filter((task) => {
        const matchesSearch =
          config.search === '' ||
          task.title.toLowerCase().includes(config.search.toLowerCase()) ||
          (task.description ?? '').toLowerCase().includes(config.search.toLowerCase());
        const matchesPriority = config.priority === undefined || task.priority === config.priority;
        const matchesTags =
          config.tags.length === 0 || config.tags.every((tag) => task.tags.includes(tag));
        return matchesSearch && matchesPriority && matchesTags;
      }),
    [tasks]
  );

  const allTags = useMemo(() => Array.from(new Set(tasks.flatMap((t) => t.tags))), [tasks]);

  return { tasks, addTask, updateTask, deleteTask, moveTask, filterTasks, allTags };
}

export type UseTasksReturn = ReturnType<typeof useTasks>;
