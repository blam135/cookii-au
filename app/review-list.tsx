import { Star } from 'lucide-react';
import { reviewsConfigured, type Review } from '@/lib/reviews';

export default function ReviewList({
  reviews,
  loading,
  loadError,
}: {
  reviews: Review[];
  loading: boolean;
  loadError: boolean;
}) {
  return (
    <div className="review-panel">
      <h3 id="customer-reviews-title">Customer reviews</h3>
      <section
        className="review-list"
        aria-labelledby="customer-reviews-title"
        tabIndex={reviews.length > 0 ? 0 : undefined}
      >
        {loading && <output>Loading sweet words…</output>}
        {loadError && (
          <output>
            We couldn’t load reviews. Please refresh to try again.
          </output>
        )}
        {!loading && !loadError && reviews.length === 0 && (
          <p>
            {reviewsConfigured
              ? 'Be the first to share your cookie moment.'
              : 'Reviews are coming soon.'}
          </p>
        )}
        {reviews.map((review) => (
          <article className="review-card" key={review.id}>
            <span className="review-stars">
              <span className="review-rating-text">
                {review.rating} out of 5 stars
              </span>
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  size={16}
                  fill={star <= review.rating ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              ))}
            </span>
            <blockquote>“{review.text}”</blockquote>
            <p className="review-author">{review.name}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
