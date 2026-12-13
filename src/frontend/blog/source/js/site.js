import { initAdmin } from './admin.js';
import { initCompanion } from './companion.js';
import { initGalleries } from './gallery.js';
import { startNavigation } from './navigation.js';
import { initMusic } from './music.js';

initGalleries();
initCompanion();
initAdmin();
initMusic();
startNavigation();
