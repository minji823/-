import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

import { CITIES, cityIconUrl } from '@/lib/domain';

// 홈 배너 아래 지역 메뉴. 고정폭 버튼들을 가운데 정렬한 flex 행 —
// 모바일에서도 가로 1행(타일·간격만 축소). 각 타일: 라운드 아이콘 + 도시명.
export async function CityGridMenu() {
  const t = await getTranslations();
  return (
    <section className="px-2 pb-10 sm:px-0 sm:pb-14">
      {/* 모바일: 타일이 flex-1로 콘텐츠 폭을 균등 분할(각 열 안에서 가운데 정렬).
          sm 이상: flex-none으로 고정폭 복귀 + 가운데 정렬 + 고정 간격(lg 130px).
          아이콘↔텍스트 간격: 모바일 8px, sm 이상 14px. */}
      <div className="flex flex-row items-start justify-between gap-4 sm:justify-center sm:gap-16 lg:gap-[130px]">
        {CITIES.map((city) => (
          <Link
            key={city}
            href={`/cities/${city}`}
            className="group flex w-14 flex-1 flex-col items-center gap-2 sm:w-20 sm:flex-none sm:gap-[14px]"
          >
            {/* 아이콘은 라운드 사각 컨테이너(input-background 토큰)로 감싼다. hover 시
                살짝 커지며 그림자, 클릭(active) 시 눌리는 느낌으로 축소. */}
            <span className="bg-input-background flex size-14 items-center justify-center rounded-2xl p-2.5 transition-all duration-200 group-hover:scale-105 group-hover:shadow-md group-active:scale-95 sm:size-20 sm:rounded-[20px] sm:p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cityIconUrl(city)}
                alt=""
                aria-hidden
                className="h-full w-full object-contain"
              />
            </span>
            <span className="text-sm font-medium tracking-[-0.28px] whitespace-nowrap text-gray-900 sm:text-[22px] sm:tracking-[-0.44px]">
              {t(`enums.city.${city}`)}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
