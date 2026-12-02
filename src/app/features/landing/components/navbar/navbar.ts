import {
  AfterViewInit,
  Component,
  DestroyRef,
  HostListener,
  OnDestroy,
  inject,
  signal,
  ElementRef,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { UserService } from '../../../../core/services/user-service';

@Component({
  selector: 'app-navbar',
  imports: [RouterLink],
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
})
export class Navbar implements AfterViewInit, OnDestroy {
  private userService = inject(UserService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private animationFrameId: number | null = null;
  private readonly menuToggle = viewChild<ElementRef<HTMLButtonElement>>('menuToggle');

  readonly sections = [
    { id: 'hero', label: 'الرئيسية', icon: 'fa-house' },
    { id: 'courses', label: 'الكورسات', icon: 'fa-book-open' },
    { id: 'how-it-works', label: 'كيف تشترك؟', icon: 'fa-circle-info' },
    { id: 'teachers', label: 'المدرسون', icon: 'fa-chalkboard-user' },
    { id: 'faq', label: 'الأسئلة الشائعة', icon: 'fa-circle-question' },
    { id: 'contact', label: 'تواصل معنا', icon: 'fa-envelope' },
  ];
  readonly activeSection = signal<string | null>(null);
  readonly menuOpen = signal(false);
  readonly mobileMenu = '(width < 1100px)';
  user = this.userService.user;

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.closeMenu();
        this.queueActiveSectionUpdate();
      });
  }

  ngAfterViewInit(): void {
    this.queueActiveSectionUpdate();
  }

  @HostListener('window:scroll')
  queueActiveSectionUpdate(): void {
    if (this.animationFrameId !== null) return;

    this.animationFrameId = window.requestAnimationFrame(() => {
      this.animationFrameId = null;
      this.updateActiveSection();
    });
  }

  selectSection(sectionId: string): void {
    this.activeSection.set(sectionId);
    this.closeMenu();
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.menuOpen() && !window.matchMedia(this.mobileMenu).matches) this.closeMenu();
    this.queueActiveSectionUpdate();
  }

  @HostListener('document:keydown.escape')
  dismissMenu(): void {
    if (!this.menuOpen()) return;
    this.closeMenu();
    this.menuToggle()?.nativeElement.focus();
  }

  closeMenu(): void {
    this.menuOpen.set(false);
  }

  ngOnDestroy(): void {
    if (this.animationFrameId !== null) {
      window.cancelAnimationFrame(this.animationFrameId);
    }
  }

  private updateActiveSection(): void {
    const currentPath = this.router.url.split(/[?#]/)[0];

    if (currentPath !== '/') {
      this.activeSection.set(null);
      return;
    }

    const sections = this.sections
      .map(({ id }) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null);

    if (!sections.length) {
      this.activeSection.set('hero');
      return;
    }

    const reachedPageEnd =
      window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;

    if (reachedPageEnd) {
      this.activeSection.set(sections.at(-1)?.id ?? 'contact');
      return;
    }

    const activationLine = window.innerHeight * 0.38;
    let currentSection = sections[0].id;

    for (const section of sections) {
      if (section.getBoundingClientRect().top <= activationLine) {
        currentSection = section.id;
      } else {
        break;
      }
    }

    this.activeSection.set(currentSection);
  }
}
