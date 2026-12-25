import { createAppRootRoute, createRoute, Outlet } from '@evjs/client';

import { TooltipProvider } from '@/components/ui/tooltip';

import ComponentGallery from './ComponentGallery';
import HomePage from './HomePage';
import NotFound from './NotFound';

function Root() {
  return (
    <TooltipProvider>
      <div className="min-h-screen bg-background p-8 text-foreground">
        <div className="mx-auto max-w-4xl space-y-6">
          <Outlet />
        </div>
      </div>
    </TooltipProvider>
  );
}

const rootRoute = createAppRootRoute({ component: Root });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

const galleryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'gallery',
  component: ComponentGallery,
});

const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '$',
  component: NotFound,
});

export const routeTree = rootRoute.addChildren([indexRoute, galleryRoute, notFoundRoute]);
