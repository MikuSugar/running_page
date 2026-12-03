import { useEffect, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import CumulativeDistance from '@/components/CumulativeDistance';
import Layout from '@/components/Layout';
import LocationStat from '@/components/LocationStat';
import RunMap, { type MapTheme } from '@/components/RunMap';
import RunTable from '@/components/RunTable';
import SVGStat from '@/components/SVGStat';
import YearsStat from '@/components/YearsStat';
import useActivities from '@/hooks/useActivities';
import useSiteMetadata from '@/hooks/useSiteMetadata';
import { IS_CHINESE } from '@/utils/const';
import styles from './index.module.css';
import {
  Activity,
  IViewState,
  filterAndSortRuns,
  filterCityRuns,
  filterTitleRuns,
  filterYearRuns,
  geoJsonForRuns,
  getBoundsForGeoData,
  scrollToMap,
  sortDateFunc,
  titleForShow,
  RunIds,
} from '@/utils/utils';

const daybreakMap: MapTheme = {
  style: 'mapbox://styles/mapbox/light-v10',
  land: '#dfede8',
  water: '#9ac8c9',
  park: '#c9dfc8',
  route: '#b51e73',
  routeOpacity: 0.86,
  routeOutline: '#fff1f8',
};

const Index = ({
  mapTheme = daybreakMap,
  useDaybreakTheme = true,
}: {
  mapTheme?: MapTheme | null;
  useDaybreakTheme?: boolean;
}) => {
  const { siteTitle } = useSiteMetadata();
  const { activities, thisYear } = useActivities();
  const [selectedYear, setSelectedYear] = useState<string | null>(thisYear);
  const year = selectedYear ?? thisYear;
  const [runIndex, setRunIndex] = useState(-1);
  const [runs, setActivity] = useState(
    filterAndSortRuns(activities, year, filterYearRuns, sortDateFunc)
  );
  const [title, setTitle] = useState('');
  const [geoData, setGeoData] = useState(geoJsonForRuns(runs));
  // for auto zoom
  const bounds = getBoundsForGeoData(geoData);
  const [intervalId, setIntervalId] = useState<number>();

  const [viewState, setViewState] = useState<IViewState>({
    ...bounds,
  });

  const changeByItem = (
    item: string,
    name: 'Year' | 'City' | 'Title',
    func: (_run: Activity, _value: string) => boolean
  ) => {
    scrollToMap();
    setSelectedYear(name === 'Year' ? item : null);
    setActivity(filterAndSortRuns(activities, item, func, sortDateFunc));
    setRunIndex(-1);
    setTitle(`${item} ${name} Running Heatmap`);
  };

  const changeYear = (y: string) => {
    if ((viewState.zoom ?? 0) > 3 && bounds) {
      setViewState({
        ...bounds,
      });
    }

    changeByItem(y, 'Year', filterYearRuns);
    clearInterval(intervalId);
  };

  const changeCity = (city: string) => {
    changeByItem(city, 'City', filterCityRuns);
  };

  const changeTitle = (title: string) => {
    changeByItem(title, 'Title', filterTitleRuns);
  };

  const locateActivity = (runIds: RunIds) => {
    const ids = new Set(runIds);

    const selectedRuns = !runIds.length
      ? runs
      : runs.filter((r: any) => ids.has(r.run_id));

    if (!selectedRuns.length) {
      return;
    }

    const lastRun = selectedRuns.sort(sortDateFunc)[0];

    if (!lastRun) {
      return;
    }
    const selectedGeoData = geoJsonForRuns(selectedRuns, {
      includeAbnormal: runIds.length > 0,
    });
    // Selected runs may have no drawable track (e.g. treadmill): fall back to
    // the heatmap instead of showing a placeholder point.
    if (runIds.length > 0 && selectedGeoData.features.length === 0) {
      setGeoData(geoJsonForRuns(runs));
      setTitle(titleForShow(lastRun));
      clearInterval(intervalId);
      scrollToMap();
      return;
    }
    // A specific selection may show a track that the heatmap filters out.
    setGeoData(selectedGeoData);
    setTitle(titleForShow(lastRun));
    clearInterval(intervalId);
    scrollToMap();
  };

  useEffect(() => {
    setViewState({
      ...bounds,
    });
  }, [geoData]);

  useEffect(() => {
    const runsNum = runs.length;
    // maybe change 20 ?
    const sliceNume = runsNum >= 20 ? runsNum / 20 : 1;
    // Build the heatmap once; each tick only slices the feature array.
    const allGeoData = geoJsonForRuns(runs);
    let i = sliceNume;
    const id = setInterval(() => {
      if (i >= runsNum) {
        clearInterval(id);
      }

      setGeoData({
        type: 'FeatureCollection',
        features: allGeoData.features.slice(0, Math.ceil(i)),
      });
      i += sliceNume;
    }, 100);
    setIntervalId(id);
    return () => clearInterval(id);
  }, [runs]);

  useEffect(() => {
    if (year !== 'Total') {
      return;
    }

    let svgStat = document.getElementById('svgStat');
    if (!svgStat) {
      return;
    }

    const handleClick = (e: Event) => {
      const target = e.target as HTMLElement;
      if (target.tagName.toLowerCase() === 'path') {
        // Use querySelector to get the <desc> element and the <title> element.
        const descEl = target.querySelector('desc');
        if (descEl) {
          // If the runId exists in the <desc> element, it means that a running route has been clicked.
          const runId = Number(descEl.innerHTML);
          if (!runId) {
            return;
          }
          locateActivity([runId]);
          return;
        }

        const titleEl = target.querySelector('title');
        if (titleEl) {
          // If the runDate exists in the <title> element, it means that a date square has been clicked.
          const [runDate] = titleEl.innerHTML.match(
            /\d{4}-\d{1,2}-\d{1,2}/
          ) || [`${+thisYear + 1}`];
          const runIDsOnDate = runs
            .filter((r) => r.start_date_local.slice(0, 10) === runDate)
            .map((r) => r.run_id);
          if (!runIDsOnDate.length) {
            return;
          }
          locateActivity(runIDsOnDate);
        }
      }
    };
    svgStat.addEventListener('click', handleClick);
    return () => {
      svgStat && svgStat.removeEventListener('click', handleClick);
    };
  }, [year]);

  return (
    <Layout bodyClassName={useDaybreakTheme ? styles.daybreak : undefined}>
      <div className="w-full lg:w-1/3">
        <h1 className="my-12 text-5xl font-extrabold italic">
          <a href="/">{siteTitle}</a>
        </h1>
        {(viewState.zoom ?? 0) <= 3 && IS_CHINESE ? (
          <LocationStat
            changeYear={changeYear}
            changeCity={changeCity}
            changeTitle={changeTitle}
          />
        ) : (
          <YearsStat year={year} onClick={changeYear} />
        )}
      </div>
      <div className="w-full lg:w-2/3">
        <RunMap
          title={title}
          viewState={viewState}
          geoData={geoData}
          setViewState={setViewState}
          changeYear={changeYear}
          thisYear={year}
          theme={mapTheme ?? undefined}
        />
        {selectedYear && (
          <CumulativeDistance
            key={selectedYear}
            runs={activities}
            year={selectedYear === 'Total' ? undefined : selectedYear}
          />
        )}
        {year === 'Total' ? (
          <SVGStat />
        ) : (
          <RunTable
            runs={runs}
            locateActivity={locateActivity}
            setActivity={setActivity}
            runIndex={runIndex}
            setRunIndex={setRunIndex}
          />
        )}
      </div>
      {/* Enable Audiences in Vercel Analytics: https://vercel.com/docs/concepts/analytics/audiences/quickstart */}
      {import.meta.env.VERCEL && <Analytics />}
    </Layout>
  );
};

export default Index;
