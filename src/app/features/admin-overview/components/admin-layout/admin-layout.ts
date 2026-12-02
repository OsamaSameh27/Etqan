import { Component, ViewEncapsulation } from '@angular/core';
import { DashboardShell } from '../../../../layouts/dashboard-shell/dashboard-shell';

@Component({
  selector: 'app-admin-layout',
  imports: [DashboardShell],
  templateUrl: './admin-layout.html',
  styleUrl: '../../pages/_admin-academics.scss',
  encapsulation: ViewEncapsulation.None,
})
export class AdminLayout {}
