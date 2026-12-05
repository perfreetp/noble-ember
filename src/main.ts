import { store } from './model/store';
import { buildDemo } from './demo/demoShot';
import './components/app';

buildDemo();
store.emit();
