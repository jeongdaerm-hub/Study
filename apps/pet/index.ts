import { registerRootComponent } from 'expo';
import { bootWeb } from '@daro/app-core';
import App from './App.tsx';

// 웹: 관리자가 고른 버전(공식/배포 전)으로 이동 + 오프라인 준비. 이동하면 화면을 그리지 않음
if (bootWeb()) registerRootComponent(App);
