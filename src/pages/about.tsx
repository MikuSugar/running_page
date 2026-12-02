import { Link } from 'react-router-dom';
import Layout from '@/components/Layout';
import styles from './index.module.css';

const customizations = [
  {
    title: '初音晨跑主题',
    description: '青绿色晨光配色、玫粉色跑步轨迹，以及专属的初音页眉和图标。',
  },
  {
    title: '异常轨迹处理',
    description:
      '过滤速度异常和漂移的 GPS 点，热力图只展示可信数据；单条记录仍可点击查看，历史数据通过本地脚本清洗修正。',
  },
  {
    title: '跑步机记录支持',
    description: '室内跑步不在地图上绘制占位坐标，只在记录表和统计中展示。',
  },
  {
    title: '前端渲染优化',
    description:
      '同步阶段预计算轨迹分段，前端按需切片渲染，降低首屏和切换年份时的开销。',
  },
];

const About = () => {
  return (
    <Layout bodyClassName={styles.daybreak}>
      <article className="mx-auto w-full max-w-3xl py-4 lg:my-8">
        <p className="mb-3 text-sm uppercase tracking-[0.3em] text-[#288c71]">
          About
        </p>
        <h1 className="mb-6 text-4xl font-extrabold italic lg:text-5xl">
          关于本站
        </h1>
        <p className="mb-4 text-lg leading-8">
          {
            '这里是我的个人跑步主页，用来记录和展示跑步轨迹、里程、配速与年度统计。数据由运动 App 同步，并通过 GitHub Actions 自动更新。'
          }
        </p>
        <p className="mb-10 text-lg leading-8">
          本站基于开源项目{' '}
          <strong className="font-semibold">yihong0618/running_page</strong>{' '}
          改造而来。这个项目（MIT 协议）可以把 Nike、Strava、Garmin、Keep
          等平台的运动记录整理成可自托管的个人跑步主页，感谢原作者和社区的开源工作。
        </p>

        <section className="mb-10">
          <h2 className="mb-4 text-2xl font-bold">本站做了哪些改造</h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {customizations.map((item) => (
              <li
                key={item.title}
                className="rounded-2xl bg-white/50 p-5 ring-1 ring-emerald-900/10"
              >
                <h3 className="mb-2 font-bold">{item.title}</h3>
                <p className="text-sm leading-6 text-[#47665d]">
                  {item.description}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mb-10">
          <h2 className="mb-4 text-2xl font-bold">技术与数据</h2>
          <p className="text-lg leading-8">
            {
              '前端使用 React、TypeScript、Vite 和 Mapbox GL 构建；运动数据通过 GitHub Actions 定时同步并预计算，页面部署在 GitHub Pages 上。本站仅用于个人记录，与上游开源项目没有隶属关系。'
            }
          </p>
        </section>

        <Link
          to="/"
          className="inline-block font-medium text-[#0a6a55] underline underline-offset-4"
        >
          ← 返回跑步主页
        </Link>
      </article>
    </Layout>
  );
};

export default About;
