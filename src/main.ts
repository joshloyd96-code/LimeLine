import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/instrument-sans/index.css';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';

mount(App, { target: document.getElementById('app')! });
