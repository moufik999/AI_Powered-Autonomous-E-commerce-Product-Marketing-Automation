/**
 * Small dashboard card: the next few scheduled posts, linking to the full Scheduled Posts tab.
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { postService } from '../services/postService';

export default function UpcomingScheduledWidget() {
  const navigate = useNavigate();
  const [upcoming, setUpcoming] = useState([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    postService
      .getScheduled()
      .then((res) => {
        const posts = res?.posts || res?.data?.posts || [];
        if (alive) setUpcoming(posts.filter((p) => p.status === 'scheduled'));
      })
      .catch((err) => console.debug('Scheduled posts notice:', err.message))
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="p-6 rounded-3xl bg-white shadow-sm border border-gray-200 dark:bg-white/5 dark:border-white/10">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">🗓️ Scheduled Posts</h2>
          <p className="text-xs text-gray-600 dark:text-slate-400">
            {loaded ? `${upcoming.length} waiting to publish` : 'Loading...'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/scheduled')}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
        >
          Manage
        </button>
      </div>
      {loaded && upcoming.length === 0 && (
        <p className="text-xs text-gray-600 dark:text-slate-400">No posts scheduled yet.</p>
      )}
      <ul className="space-y-2">
        {upcoming.slice(0, 3).map((p) => (
          <li key={p._id} className="flex items-center gap-3 text-xs">
            {p.photocardUrl ? (
              <img src={p.photocardUrl} alt="" className="w-10 h-10 rounded-lg object-cover border border-gray-200 dark:border-white/10" />
            ) : (
              <span className="w-10 h-10 rounded-lg bg-gray-100 dark:bg-white/10 flex items-center justify-center">📝</span>
            )}
            <div className="min-w-0">
              <div className="font-bold text-gray-900 dark:text-white truncate">{p.productName}</div>
              <div className="text-gray-600 dark:text-slate-400">
                {new Date(p.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: false })} → {p.facebookPageName || 'Facebook Page'}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
