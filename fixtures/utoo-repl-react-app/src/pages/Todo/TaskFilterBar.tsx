import { Search } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { FilterConfig, Priority } from '@/types/todo';

interface TaskFilterBarProps {
  filterConfig: FilterConfig;
  allTags: string[];
  onChange: (config: FilterConfig) => void;
}

export function TaskFilterBar({ filterConfig, allTags, onChange }: TaskFilterBarProps) {
  const toggleTag = (tag: string) => {
    const next = filterConfig.tags.includes(tag)
      ? filterConfig.tags.filter((t) => t !== tag)
      : [...filterConfig.tags, tag];
    onChange({ ...filterConfig, tags: next });
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 shadow-sm">
      <div className="relative min-w-48 flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Search tasks"
          className="pl-9"
          placeholder="Search tasks..."
          value={filterConfig.search}
          onChange={(e) => onChange({ ...filterConfig, search: e.target.value })}
        />
      </div>

      <Select
        value={filterConfig.priority ?? 'all'}
        onValueChange={(v) =>
          onChange({ ...filterConfig, priority: v === 'all' ? undefined : (v as Priority) })
        }
      >
        <SelectTrigger className="w-36">
          <SelectValue placeholder="Priority" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Priorities</SelectItem>
          <SelectItem value="high">High</SelectItem>
          <SelectItem value="medium">Medium</SelectItem>
          <SelectItem value="low">Low</SelectItem>
        </SelectContent>
      </Select>

      {allTags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {allTags.map((tag) => (
            <Badge
              key={tag}
              role="button"
              tabIndex={0}
              variant={filterConfig.tags.includes(tag) ? 'default' : 'outline'}
              className={cn(
                'cursor-pointer select-none',
                filterConfig.tags.includes(tag) && 'hover:bg-primary/80'
              )}
              onClick={() => toggleTag(tag)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') toggleTag(tag);
              }}
              aria-pressed={filterConfig.tags.includes(tag)}
            >
              {tag}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
