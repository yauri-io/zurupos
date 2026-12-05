<script setup lang="ts">
// Brand icons for the contact links, from the brands' own files (the Google
// Maps pin, WhatsApp's digital RGB glyph in green, Instagram's gradient glyph).
// The paths are copied unchanged; the colours are the brands' own, so don't
// tint them with the template accent. Drawn inline so the page needs no extra
// request. Decorative only: the link carries the accessible name.
defineProps<{ name: 'map' | 'whatsapp' | 'instagram' }>()

// Instagram's gradient glyph is the official vector outline clipping their
// gradient image. The 2500 px gradient (10.9 MB in the brand file) is cropped
// to the visible area and scaled to a 72 px JPEG: a smooth gradient loses
// nothing visible at icon size, and the edges stay vector-sharp. data: images
// are allowed by the menu CSP (apps/menu/server/utils/csp.ts).
const instagramGradient =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCABIAEgDASIAAhEBAxEB/8QAHAAAAQQDAQAAAAAAAAAAAAAAAAMEBQYBAgcI/8QAIxAAAgEEAQUBAQEAAAAAAAAAAAECAwQFESESIjEyQQZRFP/EABsBAAIDAQEBAAAAAAAAAAAAAAUGAwQHCAEC/8QAIREAAQQCAwADAQAAAAAAAAAAAQACAwQFERIhMQYTQRT/2gAMAwEAAhEDEQA/APOcbN78CsLFv4T8cW18Hdvim34O8nWg0bWgQY5zzrSrUcVKfwe2/wCdc3vpLhaYZPT6SYtsRFJdonZLNCPoFPePwIfouCp9n+aUdbiTNtglDXaWilYQh/Bwreml4FM5gv8A1OcOGjjHir1LGKHwcKzUfhMujATnSSBlnIch2UTZSDfFDztVrwA/qwSATZ7TS/1WhAEwnh1F+DNLHqL8E9WjF7GrjyOVv5ZE1pHJLzMS1jtgLFtaqK8DhtRWkaqWlpGu9mfWc+LL+imeCERN0Fv1GesTMSeiWO9seqzpKSmJTqGkpiM6hRtZDQ9UjWLapPaAbymAqyXiXeqXgpRbkjKotse0LVz+EhRxjlzoySfPSOPbkMfK1qhv87/gf53/AAsSxL16mk8W0vBLUzXfZUf9LVXZUmhCpFonq9g1vgjbi1a3wOkGZBb6rDJQ5RVRiEpjqvScRnNaZI+/9v6iLNFayfAGPZgfbI3SDkvS7S6fjMT1JdpY7TBdSXaSGHxalrguGPw6aXac2zWSCs0tXuB1tU+P57a9RKt+eevU6bTwqa9TFXBJr1KrLzmnooQMmd+rj15gXHfaV6/xLjvtO2X2ATi+0qOZwXSpdodq5Vw62jNTJcj6uP3tk474Ia4oab4L/l8Z0OXBVbu01J8D1j7v2OGynKvZ5BQtOjtgSMaHSwNqxsTZIA4q7zXozBWqajwXfHWa6VwAHF9gnaxS847Km6NmtLgUlZJrwAAwuKXy87TG6x6knwVLO4xKMuAAuQOIKJVJHcguZ/oLFRcuCi5ChqT4AB+xcjgQtNx7iWhRdSnoAA33FWJBWHaYgV//2Q=='
</script>

<template>
  <svg
    v-if="name === 'map'"
    class="zm-icon"
    viewBox="0 0 92.3 132.3"
    width="18"
    height="26"
    aria-hidden="true"
    focusable="false"
  >
    <path fill="#1a73e8" d="M60.2 2.2C55.8.8 51 0 46.1 0C32 0 19.3 6.4 10.8 16.5l21.8 18.3z" />
    <path fill="#ea4335" d="M10.8 16.5C4.1 24.5 0 34.9 0 46.1c0 8.7 1.7 15.7 4.6 22l28-33.3z" />
    <path
      fill="#4285f4"
      d="M46.2 28.5c9.8 0 17.7 7.9 17.7 17.7c0 4.3-1.6 8.3-4.2 11.4c0 0 13.9-16.6 27.5-32.7c-5.6-10.8-15.3-19-27-22.7L32.6 34.8c3.3-3.8 8.1-6.3 13.6-6.3"
    />
    <path
      fill="#fbbc04"
      d="M46.2 63.8c-9.8 0-17.7-7.9-17.7-17.7c0-4.3 1.5-8.3 4.1-11.3l-28 33.3c4.8 10.6 12.8 19.2 21 29.9l34.1-40.5c-3.3 3.9-8.1 6.3-13.5 6.3"
    />
    <path
      fill="#34a853"
      d="M59.1 109.2c15.4-24.1 33.3-35 33.3-63c0-7.7-1.9-14.9-5.2-21.3L25.6 98c2.6 3.4 5.3 7.3 7.9 11.3c9.4 14.5 6.8 23.1 12.8 23.1s3.4-8.7 12.8-23.2"
    />
  </svg>
  <svg
    v-else-if="name === 'whatsapp'"
    class="zm-icon"
    viewBox="0 0 720 720"
    width="24"
    height="24"
    aria-hidden="true"
    focusable="false"
  >
    <path
      fill="#25d366"
      d="M360,0C161.18,0,0,161.18,0,360c0,65.41,17.45,126.75,47.94,179.61L0,720l187.02-44.21c51.34,28.18,110.28,44.21,172.98,44.21,198.82,0,360-161.18,360-360S558.82,0,360,0ZM360,655.52c-60.17,0-116.13-17.98-162.82-48.87l-110.49,28.14,30.99-105.61c-33.53-47.93-53.2-106.26-53.2-169.19,0-163.21,132.31-295.52,295.52-295.52s295.52,132.31,295.52,295.52-132.31,295.52-295.52,295.52Z"
    />
    <path
      fill="#25d366"
      d="M444.35,407.52l87.1,41.06c4,1.88,6.56,5.94,6.2,10.34-.94,11.46-5.54,34.43-26.13,55.02-58.12,58.12-162.49-7.64-166.74-10.18-25.67-13.79-50.06-32.24-73.19-55.36-23.12-23.12-41.58-47.52-55.37-73.19-2.55-4.24-68.31-108.61-10.18-166.74,20.59-20.59,43.56-25.19,55.02-26.13,4.41-.36,8.46,2.2,10.34,6.2l41.07,87.1c1.94,4.12,1.09,9.02-2.13,12.24l-30.61,30.61c-6.62,6.62-8.56,16.93-4,25.11,11.17,20.03,26.19,39.32,43.59,57.07,17.75,17.4,37.04,32.43,57.07,43.59,8.18,4.56,18.48,2.62,25.11-4l30.61-30.61c3.22-3.22,8.12-4.08,12.24-2.13Z"
    />
  </svg>
  <svg
    v-else
    class="zm-icon"
    viewBox="0 0 2499.85 2499.85"
    width="22"
    height="22"
    aria-hidden="true"
    focusable="false"
  >
    <clipPath id="zm-ig-glyph">
      <path
        d="m1249.92,225.18c333.75,0,373.28,1.25,505.09,7.27,121.88,5.56,188.06,25.9,232.1,43.03,58.37,22.69,99.99,49.74,143.73,93.48,43.73,43.74,70.84,85.37,93.48,143.73,17.13,44.04,37.47,110.22,43.03,232.1,6.01,131.81,7.27,171.33,7.27,505.09s-1.25,373.27-7.27,505.08c-5.56,121.88-25.9,188.06-43.03,232.1-22.69,58.37-49.74,99.99-93.48,143.73-43.74,43.73-85.37,70.84-143.73,93.48-44.04,17.13-110.22,37.47-232.1,43.03-131.8,6.01-171.33,7.27-505.09,7.27s-373.27-1.25-505.08-7.27c-121.88-5.56-188.06-25.9-232.1-43.03-58.37-22.7-99.99-49.75-143.73-93.48-43.73-43.74-70.84-85.37-93.48-143.73-17.14-44.04-37.47-110.22-43.03-232.1-6.01-131.8-7.27-171.33-7.27-505.08s1.25-373.27,7.27-505.09c5.56-121.88,25.9-188.06,43.03-232.1,22.69-58.37,49.74-99.99,93.48-143.73,43.74-43.73,85.37-70.84,143.73-93.48,44.04-17.13,110.22-37.47,232.1-43.03,131.8-5.96,171.33-7.27,505.08-7.27Zm0-225.18c-339.46,0-382.04,1.45-515.35,7.51-133.06,6.06-223.89,27.21-303.39,58.11-82.21,31.96-151.89,74.7-221.38,144.18-69.48,69.49-112.26,139.17-144.18,221.38-30.91,79.51-52.05,170.38-58.11,303.39C1.45,867.89,0,910.47,0,1249.92s1.45,382.04,7.51,515.35c6.06,133.06,27.21,223.89,58.11,303.39,31.96,82.21,74.7,151.89,144.18,221.38,69.49,69.49,139.22,112.22,221.38,144.18,79.51,30.91,170.38,52.05,303.39,58.11,133.31,6.06,175.89,7.51,515.35,7.51s382.04-1.45,515.35-7.51c133.06-6.06,223.89-27.21,303.39-58.11,82.21-31.97,151.89-74.7,221.38-144.18,69.49-69.49,112.22-139.22,144.18-221.38,30.91-79.5,52.05-170.38,58.11-303.39,6.06-133.31,7.51-175.89,7.51-515.35s-1.45-382.04-7.51-515.35c-6.06-133.06-27.21-223.89-58.11-303.39-31.97-82.21-74.7-151.89-144.18-221.38-69.49-69.48-139.22-112.22-221.38-144.18-79.5-30.91-170.38-52.05-303.39-58.11C1631.97,1.45,1589.38,0,1249.92,0Zm0,608.08c-354.49,0-641.84,287.35-641.84,641.84s287.35,641.85,641.84,641.85,641.85-287.36,641.85-641.85-287.36-641.84-641.85-641.84Zm0,1058.51c-230.09,0-416.66-186.51-416.66-416.66s186.57-416.66,416.66-416.66,416.66,186.51,416.66,416.66-186.57,416.66-416.66,416.66ZM1917.12,432.74c-82.86,0-149.99,67.13-149.99,149.99s67.13,150,149.99,150,150-67.14,150-150-67.13-149.99-150-149.99Z"
      />
    </clipPath>
    <image
      :href="instagramGradient"
      width="2499.85"
      height="2499.85"
      preserveAspectRatio="none"
      clip-path="url(#zm-ig-glyph)"
    />
  </svg>
</template>
