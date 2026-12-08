"use client"

/**
 * Toaster (design round 8 Dec): bottom right, 20 px inside the content area, never clipped; full width on phones.
 * At most 3 stacked, newest at the bottom; Esc closes the newest; announced politely. Our toasts are custom and
 * unstyled (lib/notify.tsx), so Sonner only places and stacks them. Reduced motion: Sonner drops its slide.
 */
import { useEffect } from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps, toast } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[role=dialog],[role=menu],[data-radix-popper-content-wrapper]")) return
      const live = toast.getToasts().filter((t) => !("dismiss" in t && t.dismiss))
      const newest = live[live.length - 1]
      if (newest) toast.dismiss(newest.id)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position="bottom-right"
      offset={20}
      mobileOffset={12}
      visibleToasts={3}
      gap={10}
      containerAriaLabel="Notifications"
      style={{ "--width": "360px" } as React.CSSProperties}
      toastOptions={{ unstyled: true, classNames: { toast: "md-toast" } }}
      {...props}
    />
  )
}

export { Toaster }
