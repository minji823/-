import { splitGoogleMapsLinks } from '@/lib/domain';

// 「구글맵 링크」 답변 표시. 입력한 글자(호텔명·메모 포함)는 그대로 보여주고, 그 안의
// 구글맵 주소만 새 탭으로 여는 링크로 바꾼다. 줄바꿈은 부모의 whitespace-pre-wrap이 살린다.
export function MapLinkText({ text }: { text: string }) {
  return (
    <>
      {splitGoogleMapsLinks(text).map((s, i) =>
        s.href ? (
          <a
            key={i}
            href={s.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary break-all underline underline-offset-2"
          >
            {s.text}
          </a>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}
