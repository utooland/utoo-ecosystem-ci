import { Link } from '@evjs/client';
import { ArrowLeft, Bell, Check, Search } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export default function ComponentGallery() {
  const [enabled, setEnabled] = useState(true);

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Component Gallery</h1>
          <p className="text-sm text-muted-foreground">
            Smoke page rendering the pruned UI component set.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/">
            <ArrowLeft className="h-4 w-4" />
            Back Home
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Controls</CardTitle>
          <CardDescription>Buttons, badges, inputs, switches, tabs, and tooltips.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button>
              <Check className="h-4 w-4" />
              Primary
            </Button>
            <Button variant="secondary">Secondary</Button>
            <Badge>Default</Badge>
            <Badge variant="outline">
              <Bell className="mr-1 h-3 w-3" />
              Outline
            </Badge>
          </div>

          <div className="grid max-w-sm gap-2">
            <Label htmlFor="gallery-search">Search</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="gallery-search" className="pl-9" placeholder="Filter components" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Switch id="gallery-switch" checked={enabled} onCheckedChange={setEnabled} />
            <Label htmlFor="gallery-switch">
              Notifications {enabled ? 'enabled' : 'disabled'}
            </Label>
          </div>

          <Tabs defaultValue="overview">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="details">Details</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">Overview panel content</TabsContent>
            <TabsContent value="details">Details panel content</TabsContent>
          </Tabs>

          <div className="flex items-center gap-3">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Hover Info</Button>
              </TooltipTrigger>
              <TooltipContent>Tooltip content</TooltipContent>
            </Tooltip>

            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">Preview Dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Gallery Dialog</DialogTitle>
                  <DialogDescription>Dialog rendered from the gallery route.</DialogDescription>
                </DialogHeader>
              </DialogContent>
            </Dialog>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
